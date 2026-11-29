// src/lib/homeContent.ts
// Hand-picked homepage features. Prices, stock and sizes are read live from the
// database by SKU; only the cropped lifestyle photo lives here (public/home).
// A product that is inactive or missing is simply skipped.
//
// To change a feature: crop the product's main photo, save it in public/home,
// and swap the sku + image below.

export type Feature = { sku: string; image: string; alt: string };

export const HERO: Feature = {
  sku: 'AST-DRE-007',
  image: '/home/hero.jpg',
  alt: 'Model in the Cream Floral Dress, a tiered ivory halter maxi with lace hem',
};

export const DEPARTMENTS = {
  women: { image: '/home/w-olive.jpg', alt: 'Model in the Olive Sleeveless Shifted Dress outside a café' },
  kids:  { image: '/home/k-stripe.jpg', alt: 'Girl on a swing in the Adventure Stripe Set' },
};

export const NEW_IN: Feature[] = [
  { sku: 'AST-DRE-005', image: '/home/w-ivory-maxi.jpg',   alt: 'Ivory White Maxi dress' },
  { sku: 'AST-DRE-027', image: '/home/w-black-beaded.jpg', alt: 'Black Beaded Maxi Dress' },
  { sku: 'AST-DRE-004', image: '/home/w-lavender.jpg',     alt: 'Lavender Floral Dress with lace hem' },
  { sku: 'AST-SET-024', image: '/home/w-beige-vest.jpg',   alt: 'Beige Button Vest Set, vest with matching trousers' },
];

export const SETS: Feature[] = [
  { sku: 'AST-SET-027', image: '/home/w-champagne.jpg',    alt: 'Champagne Beige Satin Set, satin blouse and trousers' },
  { sku: 'AST-SET-004', image: '/home/w-white-coords.jpg', alt: 'Minimalist White Coords Set, vest and trousers' },
];

export const KIDS: Feature[] = [
  { sku: 'AST-KID-009', image: '/home/k-astronaut.jpg', alt: 'Boy in the Astronaut Kid Set, black tee and denim shorts' },
  { sku: 'AST-KID-016', image: '/home/k-bunny.jpg',     alt: 'Girl in the Bunny Set, yellow overalls with a knitted bunny' },
  { sku: 'AST-KID-010', image: '/home/k-stripe.jpg',    alt: 'Girl in the Adventure Stripe Set, striped knit top and khaki shorts' },
  { sku: 'AST-KID-013', image: '/home/k-bear.jpg',      alt: 'Boy in the Pocket Bear Set, striped polo and cream shorts' },
];
