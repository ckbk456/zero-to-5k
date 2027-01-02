# Brand

The name is `Zero to 5K` ([product](logic/product.md)). The identity extends the app's existing "blue track" theme.

## The mark

A running track seen from above is also a zero. The mark is that track: two lanes, leaning forward ten degrees. Each lane has a yellow start block, and the outer one sits a step ahead, as in a real staggered start. The blocks are where the user is: at the start, one step in front of the other.

Its geometry lives only in `scripts/generate-brand.mjs`. Change it there and regenerate; do not edit the exported files.

## Color

| Name           | Hex       | Use                                                         |
| -------------- | --------- | ----------------------------------------------------------- |
| Track blue     | `#163C9E` | Icon background, mark on light backgrounds, stage panel     |
| Lane white     | `#FFFFFF` | Mark and lettering on track blue or dark backgrounds        |
| Start yellow   | `#FFC83D` | Start blocks on track blue or dark backgrounds              |
| Start yellow 2 | `#F2AE14` | Start blocks on light backgrounds, where yellow needs depth |
| Ink            | `#0B1D3A` | Lettering on light backgrounds                              |
| Paper / night  | `#F2F5FA` | Light launch screen; the dark one is `#071327`              |

Yellow belongs to the start blocks. It is not a UI accent: amber already means caution in the app. Interface colors are in `src/theme/colors.ts`.

## Lettering

The logo sets the name in Saira SemiCondensed ExtraBold, leaned to match the mark; its round letters share the mark's track shape. It is stored as outlines, so no font ships with the app. Interface text stays in the system font, which keeps Dynamic Type working.

## Use

- Use the full logo once per screen at most, and the mark alone where the name is already present.
- On photos or other colors, use the app icon rather than the bare mark.
- Do not straighten, recolor, outline, or fill the mark, and do not move the start blocks level.

## Files

| File                                                | Where it appears                                   |
| --------------------------------------------------- | -------------------------------------------------- |
| `assets/images/icon*.png`                           | iOS icon: light, dark, tinted; Android legacy icon |
| `assets/images/adaptive-*.png`                      | Android adaptive and themed icons                  |
| `assets/images/splash*.png`                         | Launch screens                                     |
| `assets/images/mark*.png`, `wordmark.png`           | In-app logo (`src/ui/brand.tsx`)                   |
| `ic_session.xml` in the session module              | Android workout notification                       |
| `assets/brand/*.svg`                                | Masters for the web, print, or a designer          |
| `assets/brand/play-icon.png`, `feature-graphic.png` | Google Play listing artwork, not yet submitted     |

Regenerate everything with `node scripts/generate-brand.mjs`. The bundle identifier keeps its old name, `com.khangcao.buildto30`; changing it would separate existing users from their data.
