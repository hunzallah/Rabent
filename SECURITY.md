# Rabbent security checklist

## Already built in
- Row Level Security on every table. Visitors can read products, categories and banners only.
- Orders are created by the database (`place_order`). It sets prices, delivery and COD fees itself, ignores any price sent by the browser, and checks stock.
- Limits per order (1 to 20 of each item, 30 lines), phone and email checks, and at most 5 orders per phone or email per hour.
- Only a super admin can add or remove admins. Customers can only see their own orders, wishlist and addresses.
- Image uploads: admins only, images only, 5 MB each.
- Security headers on every page (see `vercel.json`): content security policy, no framing, no sniffing, HTTPS only.
- Search-engine pages escape all product text and only accept http(s) image links.
- `.env` is in `.gitignore`. Only the public anon key is used. The service_role key is never in this project.

## Do these in your dashboards (about 15 minutes)
1. Supabase, Authentication, Providers, Email: turn on "Confirm email" and set a minimum password length of 8 or more.
2. Supabase, Authentication, Rate Limits: leave the defaults on.
3. Supabase, Authentication, URL Configuration: Site URL is `https://rabent.vercel.app`, and the same address in Redirect URLs. Remove any `localhost` entries once you finish testing.
4. Use a long, unique password for the admin account. Do not reuse it anywhere.
5. Turn on two-step login on GitHub, Vercel and Supabase.
6. Never paste the `service_role` key anywhere. If you ever did, rotate it in Supabase, Settings, API.
7. Supabase, Project Settings, Billing is not needed. Free tier pauses after 7 days of no use, so open the site at least once a week.

## Running the tests
`npm install` then `npm run test:security`. It builds a test database from all migrations and tries 42 attacks.
