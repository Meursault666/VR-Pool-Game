// spec.js
// -----------------------------------------------------------------------------
// Every physical dimension in the game lives here, in METERS (and m/s, m/s^2).
// Other modules read from SPEC instead of hard-coding numbers, so if a size
// feels wrong in the headset this is the one file to change.
//
// Regulation values come from WPA equipment specs for a 9 ft table.
// Values marked (chosen) are not in the regulations; they are reasonable
// looks-right numbers picked for Phase 1 and can be tuned freely.
// -----------------------------------------------------------------------------

const INCH = 0.0254;

export const SPEC = Object.freeze({
  INCH,

  table: Object.freeze({
    // Playing surface = cloth area inside the cushion noses (9 ft table).
    playLength: 2.540,            // 100"
    playWidth: 1.270,             // 50"
    surfaceHeight: 0.762,         // 30" floor to cloth

    // Pocket mouths, measured between the cushion noses.
    cornerPocketMouth: 4.5 * INCH,
    sidePocketMouth: 5.0 * INCH,

    // Cushion nose height above the cloth, as a fraction of ball diameter.
    cushionNoseRatio: 0.635,

    cushionWidth: 2.0 * INCH,     // (chosen) nose to rail, seen from above
    railWidth: 4.5 * INCH,        // (chosen) wood rail top width
    railLipAboveNose: 0.008,      // (chosen) rail top sits a little above nose
    bodyDepth: 0.20,              // (chosen) cloth down to bottom of apron
    legSize: 0.14,                // (chosen) square leg thickness
    legInset: 0.22,               // (chosen) legs in from the outer corners

    // Pocket holes drawn as dark cylinders (no pocket physics in Phase 1).
    cornerPocketRadius: 0.068,    // (chosen) ~ 5.4" hole
    cornerPocketOffset: 0.030,    // (chosen) hole center pushed out diagonally
    sidePocketRadius: 0.065,      // (chosen)
    sidePocketOffset: 0.035,      // (chosen) hole center pushed out from nose line
    pocketDepth: 0.16,            // (chosen) how far the dark cylinder goes down

    // Corner pocket jaws are cut back at 45 degrees; side jaws much less.
    sideJawSetback: 0.015,        // (chosen)

    diamondSize: 0.018,           // (chosen) sight marker size
  }),

  ball: Object.freeze({
    diameter: 0.05715,            // 2.25"
    radius: 0.028575,
  }),

  // The cue stick (js/cue.js draws it, js/cue-control.js moves it).
  cue: Object.freeze({
    length: 1.473,                // 58"
    tipDiameter: 0.013,           // 13 mm
    tipLength: 0.008,             // leather tip
    ferruleLength: 0.022,         // white ferrule behind the tip
    buttDiameter: 0.031,          // at the bumper
    jointFromTip: 0.74,           // shaft/butt joint (chosen)
    wrapStartFromButt: 0.20,      // grip wrap region (chosen)
    wrapEndFromButt: 0.46,
    gripFromButt: 0.30,           // where the back hand holds it (chosen)
  }),

  room: Object.freeze({
    length: 4.5,                  // along X (same axis as the table's length)
    width: 3.5,                   // along Z
    height: 2.6,                  // (chosen)
    rugLength: 3.6,               // (chosen)
    rugWidth: 2.4,                // (chosen)
    lampHeightAboveCloth: 0.95,   // (chosen) bottom of lamp shade to cloth
    lampShadeLength: 1.3,         // (chosen)
    lampShadeWidth: 0.42,         // (chosen)
  }),

  player: Object.freeze({
    desktopEyeHeight: 1.6,        // camera height in flat (non-VR) mode
    standingEyeHeight: 1.6,       // seated mode lifts the head to this height
    maxSeatedLift: 0.9,           // never lift a seated player more than this
    wallMargin: 0.25,             // closest the head may get to a wall
    walkSpeed: 1.4,               // m/s, controller walk and WASD
    snapTurnDegrees: 30,
    smoothTurnDegPerSec: 100,     // smooth turn speed at full stick
    teleportArcSpeed: 7,          // m/s launch speed of the teleport arc (range)
    teleportTableMargin: 0.15,    // can't teleport within this of the table
    stickDeadzone: 0.2,
    tableHeightSpeed: 0.2,        // m/s while adjusting the grabbed table
    tableHeightRange: 0.20,       // table may go +/- this far from regulation
    spawnZ: 1.25,                 // start standing at the long side of the table
  }),
});
