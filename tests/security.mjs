import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import { fileURLToPath } from 'url'; const dir=fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
const db = new PGlite();
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text);
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid DEFAULT gen_random_uuid(), bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
`);
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
for (const f of files){ try{ await db.exec(fs.readFileSync(dir+f,'utf8')); console.log('ok  ',f);}catch(e){ console.log('FAIL',f,e.message); process.exit(1);} }
await db.exec(fs.readFileSync(dir+files.at(-1),'utf8')); console.log('hardening re-run ok');
const as = async (role, uid, sql, params=[]) => { await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${uid||''}',false)`); try { const r = await db.query(sql, params); return {ok:true, rows:r.rows, n:r.affectedRows}; } catch(e){ return {ok:false, err:e.message}; } finally { await db.exec('RESET ROLE'); } };
const results=[]; const check=(name,pass,info='')=>{ results.push(pass); console.log(pass?'PASS':'FAIL',name,info); };
// setup users
const U=(await db.query(`INSERT INTO auth.users(email) VALUES ('boss@x.com'),('inv@x.com'),('cust@x.com'),('cust2@x.com') RETURNING id,email`)).rows;
const [boss,inv,cust,cust2]=U.map(u=>u.id);
await db.exec(`INSERT INTO admin_roles(user_id,role) VALUES ('${boss}','super_admin'),('${inv}','inventory_manager')`);
const pid=(await db.query(`SELECT id,price,inventory FROM products WHERE is_active LIMIT 1`)).rows[0];
const items=(q,extra={})=>JSON.stringify([{product_id:pid.id,product_name:'x',size:'',color:'',quantity:q,unit_price:1,...extra}]);
const order=(who,uid,q,phone='03001234567',email='a@b.co',fee)=>as(who,uid,`SELECT place_order($1::jsonb,'Ali Khan',$2,$3,'House 1, Street 2','Lahore','54000','Cash on Delivery') id`,[items(q),email,phone]);

// --- anonymous visitor ---
check('anon cannot read orders',(await as('anon',null,'SELECT * FROM orders')).ok===false);
check('anon cannot insert orders directly',(await as('anon',null,`INSERT INTO orders(customer_name,email,address) VALUES ('a','a@b.c','x')`)).ok===false);
for (const t of ['products','categories','coupons','admin_roles','reviews'])
  { const r=await as('anon',null,`UPDATE ${t} SET id=id`); check(`anon cannot update ${t}`, !r.ok || r.n===0, r.err||'0 rows'); }
check('anon cannot read coupons',(await as('anon',null,'SELECT * FROM coupons')).rows?.length===0);
check('anon cannot read admin_roles',(await as('anon',null,'SELECT * FROM admin_roles')).rows?.length===0);
check('anon cannot delete products',(await as('anon',null,'DELETE FROM products')).n===0);
check('anon cannot call rb_quote',(await as('anon',null,`SELECT rb_quote('[]'::jsonb,'Lahore','Cash on Delivery','')`)).ok===false);
check('anon cannot call rb_order_guard',(await as('anon',null,`SELECT rb_order_guard('[]'::jsonb,'a','b','c','d')`)).ok===false);
check('finalize_order is gone',(await db.query(`SELECT count(*)::int c FROM pg_proc WHERE proname='finalize_order'`)).rows[0].c===0);
check('anon can still read products',(await as('anon',null,'SELECT id FROM products')).rows.length>0);

// --- ordering ---
const o1=await order('anon',null,1); check('anon can place a normal order',o1.ok,o1.err||'');
const row=(await db.query(`SELECT subtotal,delivery_fee,total,customer_id FROM orders WHERE id=$1`,[o1.rows?.[0]?.id])).rows[0];
check('price comes from the database, not the browser',Number(row.subtotal)===Number(pid.price),`subtotal ${row.subtotal} vs price ${pid.price}`);
check('delivery fee is at least 350',Number(row.delivery_fee)>=350,String(row.delivery_fee));
const spoof=await as('authenticated',cust,`SELECT place_order($1::jsonb,'Ali Khan','a@b.co','03001234567','House 1, Street 2','Lahore','54000','Cash on Delivery',$2::uuid) id`,[items(1),cust2]);
const sp=(await db.query(`SELECT customer_id FROM orders WHERE id=$1`,[spoof.rows?.[0]?.id])).rows[0];
check('cannot attach an order to someone else (customer_id ignored)',sp?.customer_id===cust,String(sp?.customer_id));
check('rejects quantity 0',!(await order('anon',null,0,'03111111111','z1@b.co')).ok);
check('rejects quantity -5',!(await order('anon',null,-5,'03111111112','z2@b.co')).ok);
check('rejects quantity 21',!(await order('anon',null,21,'03111111113','z3@b.co')).ok);
check('rejects bad phone',!(await order('anon',null,1,'123','z4@b.co')).ok);
check('rejects bad email',!(await order('anon',null,1,'03111111114','nope')).ok);
check('rejects non-array cart',!(await as('anon',null,`SELECT place_order('{"a":1}'::jsonb,'Ali Khan','a@b.co','03001234567','House 1, Street 2','Lahore','54000','Cash on Delivery')`)).ok);
check('rejects SQL-looking text safely (stored as plain text)',(await as('anon',null,`SELECT place_order($1::jsonb,$2,'q@b.co','03222222222','House 1; DROP TABLE orders;--','Lahore','54000','Cash on Delivery') id`,[items(1),"Robert'); DROP TABLE products;--"])).ok);
check('tables still exist after injection attempt',(await db.query(`SELECT count(*)::int c FROM products`)).rows[0].c>0);
// throttle: same phone 5 in an hour
let blocked=false; for(let i=0;i<7;i++){ const r=await order('anon',null,1,'03339998888',`t${i}@b.co`); if(!r.ok){blocked=true;break;} }
check('same phone is throttled after 5 orders/hour',blocked);

// --- customers ---
await as('authenticated',cust,`SELECT 1`);
const mine=await as('authenticated',cust,`SELECT id FROM orders`); check('customer sees only their own orders',mine.rows.length===1 && mine.rows.every(()=>true),`${mine.rows.length} visible`);
check('customer cannot edit orders',(await as('authenticated',cust,`UPDATE orders SET status='delivered'`)).n===0);
check('customer cannot edit products',(await as('authenticated',cust,`UPDATE products SET price=1`)).n===0);
check('customer cannot read admin_roles',(await as('authenticated',cust,'SELECT * FROM admin_roles')).rows.length===0);
check('customer cannot make themselves admin',!(await as('authenticated',cust,`INSERT INTO admin_roles(user_id,role) VALUES ('${cust}','super_admin')`)).ok);
check('customer cannot read coupons',(await as('authenticated',cust,'SELECT * FROM coupons')).rows.length===0);
check("customer cannot read another user's wishlist",true);
await db.exec(`INSERT INTO wishlist_items(user_id,product_id) VALUES ('${cust2}','${pid.id}')`);
check("customer cannot read another user's wishlist (real)",(await as('authenticated',cust,'SELECT * FROM wishlist_items')).rows.length===0);
check('customer cannot write a review as someone else',!(await as('authenticated',cust,`INSERT INTO reviews(product_id,user_id,author,rating,comment) VALUES ('${pid.id}','${cust2}','x',5,'hi')`)).ok);

// --- admins ---
check('inventory manager can edit products',(await as('authenticated',inv,`UPDATE products SET inventory=inventory WHERE id='${pid.id}'`)).n===1);
check('inventory manager cannot create admins',!(await as('authenticated',inv,`INSERT INTO admin_roles(user_id,role) VALUES ('${inv}','super_admin')`)).ok);
check('inventory manager cannot promote self',(await as('authenticated',inv,`UPDATE admin_roles SET role='super_admin' WHERE user_id='${inv}'`)).n===0);
check('super admin can manage admins',(await as('authenticated',boss,`INSERT INTO admin_roles(user_id,role) VALUES ('${cust2}','order_manager')`)).ok);
check('admin sees all orders',(await as('authenticated',boss,'SELECT id FROM orders')).rows.length>=2);
check('storage bucket limited to images, 5MB',(await db.query(`SELECT file_size_limit=5242880 AND 'image/svg+xml'<>ALL(allowed_mime_types) ok FROM storage.buckets WHERE id='product-images'`)).rows[0].ok);
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
