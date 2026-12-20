# Wembly recovery build

Open `wembly-recovery.html` directly in Chrome. Arrows aim/adjust height; hold and release Space to strike.

**Edit Course**: click a gate or obstacle to select it, drag it to move, or click empty ground to move the selected obstacle. Release to save as one undoable edit; Escape cancels the drag. The numeric placement controls remain available. Apply yaw and uniform scale in the inspector. Use the 0.5 m grid toggle for placement, drag Add Obstacle from the palette to place a new object, or click it to add at the center. Top-down, angled and player views share the same layout. Undo/redo, automatic local drafts, and JSON import/export include transforms and stable obstacle IDs. Older Wembly Recovery v1 drafts default to yaw 0° and scale 1. This format is not the canonical Manus format.

**Edit gates**: expand Edit gates, select an existing gate, enter X/Z in metres, then use Move Gate. Move Earlier/Later changes the order shown on signs and used in Test Play and the route check. The start and finish are fixed. Gate edits are included in undo/redo, local drafts and JSON import/export. Older v1 drafts without gate data restore the original positions and order.

**Route check**: Edit Course reports the result from the pentagram through the ordered gates to the finish stick. Test Play is disabled only when the live collision rules prove a required target cannot be reached. You can still edit, save and export a blocked draft. Rolling and jump routes found by the grid and sampled Trimmed-grass shots are candidates, not a guarantee of playability. The bounded check can miss narrow gaps, alternative launches and banks; uncertain layouts remain playable. Sized jump logs export their exact clearance and the editor overlay uses the same threshold as gameplay.

**Rebuild and verify**: with Node.js and installed Google Chrome, run `npm ci`, `npm run typecheck`, `npm run build -- candidate.html`, then `npm run smoke -- candidate.html`. After smoke passes, replace `wembly-recovery.html` with the candidate if desired. No dev server is needed; the pinned Vite release has security advisories, so do not expose its dev server.

Local checkpoints: `wembly-pre-b6.html` (prior build), `wembly-b6-b9.html` (route validation), and `wembly-b1-transforms.html` (editor transforms), and `wembly-pre-b1-gates.html` (standalone before gate editing). The main file also includes improved target coverage proof and live jump replay verification in `smoke.mjs`.

B1 is partial: viewport rotation/scale gizmos, start/finish editing, expanded field, terrain/valley tools and field forces remain open. Other local gaps include B5 and B8/B10/B11; hosted accounts, publishing and Manus deployment were not part of this recovery.
