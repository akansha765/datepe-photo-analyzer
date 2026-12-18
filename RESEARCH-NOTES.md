# Research notes (sources only — write the write-up in your own words)

These are the sources behind each scoring decision. Read them, then explain in your own words why you chose each weight.

| Scoring decision in the app | What the source found | Source |
|---|---|---|
| Sunglasses cap (6.5/10), covered face penalty | Photofeeler: across 60,000+ ratings of 800 profile photos, sunglasses lowered likability by 0.36 on average (on a −5 to +5 scale); hair over the eyes also lowered scores | https://blog.photofeeler.com/?p=32 |
| Sunglasses, filters, selfies, mirror selfies all reduce score | Hinge's own help page lists sunglasses, filters, selfies (especially bathroom/mirror) and posed photos as getting FEWER likes; smiles and candid photos get MORE | https://help.hinge.co/hc/en-us/articles/360011321953 |
| Group photo cap (5/10) and two-person cap (6/10) | Hinge data: solo shots were 69% more likely to get a like; experts say a group first photo makes people guess which one is you | https://www.yahoo.com/beauty/6-most-popular-types-photos-193132045.html , https://www.narcity.com/best-photos-to-use-on-hinge-according-to-a-dating-app-expert |
| Selfie penalty (arm's length ×0.9, mirror ×0.8) | Hinge report: selfies 40% less likely to get a like; only 13% of successful profiles had mirror selfies | https://www.thecourier.co.uk/fp/news/2544146/men-not-show-teeth-dating-app-according-research/ , https://www.aol.com/biggest-turn-off-online-dating-130000420.html |
| Smile + eye contact = 15 points | Photofeeler analysed millions of photos: smiling helped male dating photos look more attractive, smart and trustworthy; serious photos rarely beat smiling ones | https://blog.photofeeler.com/the-science-of-smiles/ |
| Why smile is not everything (neutral still gets 65%) | OkCupid (2010, 7,000 photos) claimed men did better NOT smiling; Photofeeler re-ran it and found no significant difference — so the evidence is mixed. That's why a neutral face loses only some points | https://gwern.net/doc/psychology/okcupid/the4bigmythsofprofilepictures.html , https://blog.photofeeler.com/?p=1904 |
| Main photo checklist (face clear, light, clean background) | Photofeeler: first photo should have eye contact, good light, a calm background and a relaxed expression | https://blog.photofeeler.com/take-photos-for-dating-apps/amp |
| Authenticity: filters / heavy edits | Hinge: 80% of successful users find filters undesirable | https://purewow.com/wellness/dating-app-turn-offs |
| "Recent" check (EXIF date > 3 years) | Dating coaches: photos must show how you look now; old photos hurt trust when you meet | https://www.aol.com/10-dating-profile-picture-dos-130000232.html |
| Blur measurement (variance of Laplacian) | Standard simple blur detector: high variance = sharp, low = blurry. Needs a tuned threshold (we use 30/80/150 on a 512px copy) | https://pyimagesearch.com/2015/09/07/blur-detection-with-opencv/ |

## Things to be ready to defend in the call
- Why face visibility gets the most weight (25): every source says the first photo must clearly show your face.
- Why the AI does not give the score: AI answers can change or be wrong, so it only describes. Our rules are fixed, testable (`npm test`) and the same for everyone.
- Why some numbers are hard caps (not just penalties): a sunglasses or group photo should never be rated "great", however good the light is.
- Fairness: no attractiveness, skin tone, gender, age or identity in the score. Lighting is checked as even/uneven, not by skin colour. No face recognition.
- Limits: the weights are informed by the research but chosen by us, not trained on real swipe data. With real DatePe like/match data, we'd tune them.
