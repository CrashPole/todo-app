// The classic (pre-2026) Kuteos app. It is served from the site root today; at the
// Kuteos 2 switch-over it moves to kuteos.com/classic/ (build with KUTEOS_CLASSIC_BASE=/classic/).
export default {
  base: process.env.KUTEOS_CLASSIC_BASE || '/',
}
