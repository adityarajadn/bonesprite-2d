// Public Neon service endpoints for the linked BoneSprite 2D production branch.
// These URLs are safe for browser bundling (no API keys, passwords, or database URLs).
// Override anytime via VITE_NEON_AUTH_URL / VITE_NEON_API_URL in .env.local or Vercel settings.
export const NEON_AUTH_URL = (
  import.meta.env.VITE_NEON_AUTH_URL ||
  'https://ep-holy-morning-bsz5zuo0.neonauth.c-7.ap-southeast-1.aws.neon.tech/neondb/auth'
).replace(/\/+$/, '');

export const NEON_API_URL = (
  import.meta.env.VITE_NEON_API_URL ||
  'https://br-rapid-glade-bsi6m2o3-api.compute.c-7.ap-southeast-1.aws.neon.tech'
).replace(/\/+$/, '');
