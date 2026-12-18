# DatePe — Profile Photo Analyzer

## Run it
```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY (free) or ANTHROPIC_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # 15 tests for the scoring logic
```
**Free key:** https://aistudio.google.com/apikey → put it in `GEMINI_API_KEY`. Gemini is used first if set; Claude only if Gemini is empty. Both get the same prompt and the same validation.

With no key, the app still runs but only does the pixel checks (light, blur, size), and it says so on screen.

## How it works

```
Browser                                   Server (/api/analyze)
───────                                   ─────────────────────
1. Upload + check the file
2. lib/imageMetrics.ts measures pixels  ─►  3. lib/vision.ts asks Gemini/Claude for OBSERVATIONS
   (brightness, contrast, clipping,           only (JSON: face visible? sunglasses? smile?
   blur = Laplacian variance, size,           background? safety flags…). No score from the AI.
   aspect ratio). Resized to a 1024px      4. sanitizeObservations() repairs bad or
   JPEG for the API.                          contradictory AI answers
                                           5. lib/scoring.ts = OUR rules → score, verdict,
6. ReportView shows the result        ◄──     reasons, tips, projected score
```

**Key idea: the AI describes the photo; our code decides the score.** The AI never gives the number out of 10.

### Scoring (lib/scoring.ts)
| Factor | Weight | Source |
|---|---|---|
| Face visibility & clarity | 25 | AI (face size, covered, number of people) |
| Expression & eye contact | 15 | AI |
| Lighting | 15 | Pixels + AI (pixels win if they disagree, 70/30) |
| Sharpness & resolution | 15 | Pixels (Laplacian variance, short side px) |
| Pose, framing & dimensions | 15 | AI framing, pose, selfie type (mirror / arm's length) + pixel aspect ratio (4:5 portrait best) |
| Background | 10 | AI |
| Looks real & recent | 5 | Photo's own date from EXIF (> 3 years old loses points) + AI (filters, AI/stock, looks dated) |

**Hard caps** (score can't go above): screenshot/meme 3, no face 3, AI/stock 4, mask 4, group (3+) 5, two people 6, very blurry 5, sunglasses 6.5.
**Safety flags** (possible minor, nudity, weapon, drugs, violence, hate symbol) → "Not allowed on DatePe".
**Verdict:** ≥7 great · 5–6.9 okay · <5 or a blocking cap → don't use.
**Improvements:** ranked by points they can win back. The projected score assumes a fix recovers about 70% of the lost points.
**Bonus ranking:** sort by score, then tie-break on face points, then sharpness. "Why it's ahead" = the factor with the biggest gap.

### Fairness
- The prompt forbids judging attractiveness, body, skin tone, race, gender, age or identity, and forbids identifying anyone.
- No factor scores looks. Lighting is judged by how even it is, never by skin colour. The pixel brightness check uses the whole image, not the skin.
- No face recognition. In the bonus, the 3 photos are treated as the same user, as given.
- "Possible minor" is only a safety block, not part of the score.

### Checking the AI
- Invalid values → safe default, and the correction is logged.
- Contradictions get fixed (for example "sunglasses + eye contact" becomes no eye contact, and "0 people + face visible" becomes no face).
- Lighting disagreement → our pixel measurement gets more weight.
- Recency: if the AI says "looks old" but the file's date is recent, the file date wins.
- Busy AI: if Gemini is busy, it retries and then tries another free model; after 30s it falls back to pixel checks and says so.
- Portrait-mode blur: if the face is large on a clean background, the whole-image blur penalty is reduced.
- Everything is shown under "How we checked the AI" in the report.

## Live-change ideas (practice these)
- Change a weight in `WEIGHTS` (must still add up to 100; a test checks this).
- Change a cap, e.g. sunglasses 6.5 → 6, in `hardCaps()`.
- Change the verdict thresholds in `buildReport()`.
- Add a new tip text in any `score*()` function.

## Extra features for the demo
- "How we score — and keep it fair" panel on the main page (weights + fairness rules).
- Compare 3 photos: ranking, a reason for each place, and a side-by-side table per factor.
- "Save report as PDF" button (use this for the sample report) and "Download .md".
- See RESEARCH-NOTES.md for the sources behind each weight.
