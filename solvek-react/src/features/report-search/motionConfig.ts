export const springSnappy = { type: "spring" as const, stiffness: 300, damping: 32 };
export const springSoft = { type: "spring" as const, stiffness: 240, damping: 30 };
/** Header search receives from below; hero fades under without y bounce. */
export const searchSlide = { type: "tween" as const, duration: 0.32, ease: [0.33, 0.0, 0.2, 1] as const };
/** List: title shifts as check slot opens, then checkbox scales in. */
export const listCheckSlot = { type: "tween" as const, duration: 0.22, ease: [0.33, 0.0, 0.2, 1] as const };
export const listCheckIn = { type: "tween" as const, duration: 0.2, delay: 0.05, ease: [0.33, 0.0, 0.2, 1] as const };
/** Enter: spring overshoot past 1 then settle. */
export const listCheckScaleIn = { type: "spring" as const, stiffness: 520, damping: 12, mass: 0.55, delay: 0.05 };
/** Select: pop to 1.1 then settle to 1. */
export const listCheckScalePop = { duration: 0.36, times: [0, 0.4, 1] as const, ease: [[0.22, 0.9, 0.3, 1], [0.22, 1.25, 0.36, 1]] as const };
export const listCheckToggle = { type: "tween" as const, duration: 0.28, ease: [0.33, 0.0, 0.2, 1] as const };
export const listCheckExit = { type: "tween" as const, duration: 0.14, ease: [0.33, 0.0, 0.2, 1] as const };
export const fadeEase = { duration: 0.3, ease: [0.25, 0.1, 0.25, 1] as const };
export const collapseEase = { duration: 0.24, ease: [0.25, 0.1, 0.25, 1] as const };
/** Applied filter bar opens and pushes the list down. */
export const appliedBarEase = { duration: 0.28, ease: [0.33, 0, 0.2, 1] as const };
/** Individual applied chip drops in from above. */
export const appliedChipIn = { duration: 0.22, ease: [0.33, 0, 0.2, 1] as const };
export const appliedChipOut = { duration: 0.16, ease: [0.33, 0, 0.2, 1] as const };
export const skeletonPulse = { duration: 1.4, ease: "easeInOut" as const, repeat: Infinity };
/** Skeleton blocks fade/rise in with a light stagger. */
export const skeletonEnter = { duration: 0.36, ease: [0.33, 0, 0.2, 1] as const };
/** Post-skeleton: facets / results rise from below. */
export const enterRise = { duration: 0.48, ease: [0.33, 0, 0.2, 1] as const };
export const enterRiseItem = { duration: 0.4, ease: [0.33, 0, 0.2, 1] as const };
/** Selected reports panel rises from below. */
export const selectedPanelIn = { duration: 0.28, ease: [0.33, 0, 0.2, 1] as const };
export const selectedPanelOut = { duration: 0.2, ease: [0.33, 0, 0.2, 1] as const };
/** Title leads; items follow after title settles. */
export const selectedTitleIn = { duration: 0.24, delay: 0.02, ease: [0.33, 0, 0.2, 1] as const };
export const selectedChipIn = { duration: 0.24, ease: [0.33, 0, 0.2, 1] as const };
export const selectedChipOut = { duration: 0.16, ease: [0.33, 0, 0.2, 1] as const };
/** First item waits for title; later items stagger. */
export const selectedChipInDelay = 0.22;
/** Bottom chat CTA rises with the selection panel. */
export const chatBarIn = { duration: 0.32, ease: [0.33, 0, 0.2, 1] as const };
export const chatBarOut = { duration: 0.2, ease: [0.33, 0, 0.2, 1] as const };
/** Selection-limit toast drops from the top. */
export const toastIn = { duration: 0.32, ease: [0.33, 0, 0.2, 1] as const };
export const toastOut = { duration: 0.22, ease: [0.33, 0, 0.2, 1] as const };
export const tapScale = {
  whileTap: { scale: 0.98 },
  transition: { type: "spring" as const, stiffness: 320, damping: 28 },
};
