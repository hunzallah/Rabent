# Getting visitors and orders for Rabbent

## Testing on rabent.vercel.app, then moving to rabbent.com
1. Test now on the Vercel address. Your orders and products live in Supabase, so they carry over to the new domain unchanged.
2. When rabbent.com is paid for: Vercel, Project, Settings, Domains, Add `rabbent.com`, then follow the DNS steps. Set rabbent.com as the primary domain, so the old address redirects to it.
3. Change `VITE_SITE_URL` in Vercel to `https://rabbent.com` and redeploy. Sitemap, canonical links and the logo data then use the new address.
4. In Search Console add rabbent.com as a new property, verify it, submit `sitemap.xml`, and request indexing for the home page.
5. In Supabase, Authentication, URL Configuration: add `https://rabbent.com` as the Site URL and in Redirect URLs.

## Where the first customers really come from
Google takes weeks for a new site, so do not wait for it. These bring buyers in the first days:
- WhatsApp: post your best 3 products on your status and in family and friends groups. Add the product link, for example `https://rabent.vercel.app/product/j10c-fighter-model-mettalic`. Each product has its own link and preview.
- Instagram and Facebook: post clear photos of each product with the price and the link in your bio. Reels showing the product in hand do best.
- Communities that already like PAF models: aviation and PAF fan pages and groups, Air University and other campus groups, and the families of PAF personnel.
- Gifts: PAF Day, Independence Day and birthdays. Say "gift for a PAF fan" in posts.
- Ask every buyer to send a photo and to share your link.

## Measuring the test
- Visitors: Vercel, your project, Analytics tab, click Enable. It shows visitors, pages and where they came from.
- Searches that show your site: Google Search Console, Performance.
- Orders: your Admin dashboard, Orders.
- Add a different tag to each link you share, for example `?utm_source=whatsapp` or `?utm_source=instagram`. Analytics then shows which place sends buyers.

## Make the site easier to buy from
- Product photos under 200 KB each, in square or 4:5 shape. Big photos slow the site on phones.
- Every product needs a 2 to 3 sentence description with the words people search ("PAF J-10C die-cast model").
- Keep stock numbers current. Sold-out items hurt trust.
