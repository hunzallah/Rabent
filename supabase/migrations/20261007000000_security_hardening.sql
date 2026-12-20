-- 8: security hardening. Safe to run more than once.

-- 1) Remove the old coupon/pin helper. place_order now handles both, and this one let anyone with an order id change it.
DROP FUNCTION IF EXISTS finalize_order(uuid, text, double precision, double precision);

-- 2) Only a super admin can add or remove admins (before, any admin could make themselves super admin).
CREATE OR REPLACE FUNCTION is_super_admin() RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM admin_roles WHERE user_id = auth.uid() AND role = 'super_admin');
$$;
GRANT EXECUTE ON FUNCTION is_super_admin() TO authenticated;
DROP POLICY IF EXISTS "admin_manage_roles" ON admin_roles;
DROP POLICY IF EXISTS "super_admin_manage_roles" ON admin_roles;
CREATE POLICY "super_admin_manage_roles" ON admin_roles FOR ALL TO authenticated USING (is_super_admin()) WITH CHECK (is_super_admin());

-- 3) Checks on every order: sane sizes and a limit on repeat orders, so bots cannot empty your stock with fake orders.
CREATE OR REPLACE FUNCTION rb_order_guard(p_items jsonb, p_name text, p_email text, p_phone text, p_address text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); v_item jsonb; v_recent integer; v_all integer;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Cart is empty'; END IF;
  IF jsonb_array_length(p_items) > 30 THEN RAISE EXCEPTION 'Too many different items in one order. Please split it.'; END IF;
  FOR v_item IN SELECT jsonb_array_elements(p_items) LOOP
    IF coalesce((v_item->>'quantity')::integer, 0) NOT BETWEEN 1 AND 20 THEN
      RAISE EXCEPTION 'You can order 1 to 20 of each item. For more, message us on WhatsApp.';
    END IF;
  END LOOP;
  IF length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Please enter your full name'; END IF;
  IF length(trim(coalesce(p_address, ''))) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Please enter a full delivery address'; END IF;
  IF length(v_digits) NOT BETWEEN 10 AND 15 THEN RAISE EXCEPTION 'Please enter a valid phone number'; END IF;
  IF coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(p_email) > 150 THEN RAISE EXCEPTION 'Please enter a valid email address'; END IF;

  SELECT count(*) INTO v_recent FROM orders
    WHERE created_at > now() - interval '1 hour'
      AND (regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits OR lower(email) = lower(p_email));
  IF v_recent >= 5 THEN RAISE EXCEPTION 'Too many orders from this phone or email in the last hour. Please message us on WhatsApp.'; END IF;
  SELECT count(*) INTO v_all FROM orders WHERE created_at > now() - interval '1 hour';
  IF v_all >= 300 THEN RAISE EXCEPTION 'We are very busy right now. Please try again in a few minutes.'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION rb_order_guard(jsonb, text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION place_order(
  p_items jsonb, p_customer_name text, p_email text, p_phone text, p_address text,
  p_city text DEFAULT '', p_postal_code text DEFAULT '', p_payment_method text DEFAULT 'Cash on Delivery',
  p_customer_id uuid DEFAULT NULL, p_coupon text DEFAULT '',
  p_lat double precision DEFAULT NULL, p_lng double precision DEFAULT NULL, p_payment_reference text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order_id uuid; v_item jsonb; v_product products%ROWTYPE; v_qty integer; v_price numeric; v_q jsonb;
BEGIN
  PERFORM rb_order_guard(p_items, p_customer_name, p_email, p_phone, p_address);
  IF p_payment_method NOT IN ('Cash on Delivery', 'Easypaisa') THEN RAISE EXCEPTION 'Unknown payment method'; END IF;
  IF p_payment_method = 'Easypaisa' AND length(trim(coalesce(p_payment_reference, ''))) < 6 THEN
    RAISE EXCEPTION 'Please enter your Easypaisa transaction ID';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Cart is empty'; END IF;

  -- Lock products and check stock first.
  FOR v_item IN SELECT jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_product FROM products WHERE id = (v_item->>'product_id')::uuid AND is_active = true FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product % is no longer available', v_item->>'product_name'; END IF;
    v_qty := (v_item->>'quantity')::integer;
    IF v_qty IS NULL OR v_qty < 1 THEN RAISE EXCEPTION 'Invalid quantity'; END IF;
    IF v_product.inventory < v_qty THEN
      RAISE EXCEPTION 'Not enough stock for %. Available: %, requested: %', v_product.name, v_product.inventory, v_qty;
    END IF;
  END LOOP;

  v_q := rb_quote(p_items, p_city, p_payment_method, p_coupon);

  INSERT INTO orders (customer_name, email, phone, address, city, postal_code, payment_method, status,
                      subtotal, discount, coupon_code, delivery_fee, cod_fee, total, weight_kg, delivery_zone,
                      latitude, longitude, payment_reference, customer_id)
  VALUES (p_customer_name, p_email, p_phone, p_address, p_city, p_postal_code, p_payment_method, 'pending',
          (v_q->>'subtotal')::numeric, (v_q->>'discount')::numeric, v_q->>'coupon',
          (v_q->>'delivery_fee')::numeric, (v_q->>'cod_fee')::numeric, (v_q->>'total')::numeric,
          (v_q->>'weight_kg')::numeric, v_q->>'zone', p_lat, p_lng, nullif(trim(coalesce(p_payment_reference, '')), ''), auth.uid())
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::integer;
    SELECT * INTO v_product FROM products WHERE id = (v_item->>'product_id')::uuid;
    SELECT price_override INTO v_price FROM product_variants
      WHERE product_id = v_product.id AND lower(size) = lower(coalesce(v_item->>'size', '')) AND price_override IS NOT NULL
      ORDER BY (lower(color) = lower(coalesce(v_item->>'color', ''))) DESC LIMIT 1;
    INSERT INTO order_items (order_id, product_id, product_name, size, color, quantity, unit_price)
    VALUES (v_order_id, v_product.id, v_product.name, v_item->>'size', v_item->>'color', v_qty, coalesce(v_price, v_product.price));
    UPDATE products SET inventory = inventory - v_qty WHERE id = v_product.id;
  END LOOP;

  RETURN v_order_id;
END $$;

GRANT EXECUTE ON FUNCTION place_order(jsonb, text, text, text, text, text, text, text, uuid, text, double precision, double precision, text) TO anon, authenticated;

-- 4) Product image uploads: images only, 5 MB each.
UPDATE storage.buckets SET file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp','image/gif','image/avif']
WHERE id = 'product-images';

-- 5) Admin helper functions are for signed-in users only.
REVOKE EXECUTE ON FUNCTION is_admin() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION admin_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION admin_role() TO authenticated;
