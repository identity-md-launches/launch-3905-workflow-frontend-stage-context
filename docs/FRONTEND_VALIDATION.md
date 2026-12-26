# Frontend validation

This covers the site in `web/` and its export in `dist/`, checked on 26 December 2026. The author of the site ran these checks; they are not an independent review. `VALIDATION.md` covers the contracts.

**Result: complete for the stated scope.** Every automated check passed on the final export. No transaction was sent to Ethereum and no real wallet was used.

## Scope and assumptions

Reviewed: the home page, the studio's five panels, the connect sheet, and the drawer's five tabs, in connected, disconnected, wrong-network, loading, empty and error states.

Choices the brief left open:

- **Tile sets.** The brief asks for 43 and names 17. Those are numbers 1 to 17. The other 26 were chosen here. The order is permanent once planes are minted, because the contract stores only the number.
- **"Dog".** The brief does not define it. It is built as a nine-square, dog-shaped polyomino.
- **`DESIGN.md`** is at `docs/DESIGN.md`. The brief asks for the repository root, but the assignment allows changes only in `web/`, `dist/` and `docs/`.
- **Whole-number positions.** The contracts store whole units and degrees, so a minted plane can differ slightly from the board. The mint panel previews the stored drawing and gives the largest corner shift.

<details>
<summary>All 43 set numbers</summary>

| Numbers | Sets |
| --- | --- |
| 1 to 10 | Hat, Turtle, Spectre, Hat + Turtle, Penrose P1, Penrose P2, Penrose P3, Ammann-Beenker, Heptagonal, Dodecagonal |
| 11 to 17 | Sphinx, Half-hex, Chair, Domino, L-tetromino, P-pentomino, Dog |
| 18 to 28 | Triangles, Squares, Hexagons, Trihexagonal, Truncated square, Truncated hexagonal, Rhombitrihexagonal, Truncated trihexagonal, Snub square, Snub hexagonal, Elongated triangular |
| 29 to 36 | Rhombille, Tetrakis square, Triakis triangular, Deltoidal trihexagonal, Kisrhombille, Cairo pentagonal, Floret pentagonal, Prismatic pentagonal |
| 37 to 43 | Enneagonal, Hendecagonal, Golden triangles, Pinwheel, Tile (1,1), T-tetromino, Pythagorean |

</details>

## Verification

Run from `web/`. `e2e` serves `dist/` under a subpath and drives it in Chromium.

| Check | Result |
| --- | --- |
| `npm run build` (includes the typecheck) | Passed: 18 assets, 1.3 MiB |
| `npm run check:export` | Passed: file hashes, ABI hashes, deployment, pool key and network block match the handoff |
| `npm test` | 98 of 98: every set tiles without gaps or overlaps, encoding agrees with the contracts', themes round-trip |
| `npm run e2e play` | 84 of 84 |
| `npm run e2e chain` | 74 of 74 |
| `npm run e2e swap` | 13 of 13 |
| `npm run e2e failure` | 10 of 10 |
| Design probe (`taste.mjs`) | 16 of 16 at 320, 390 and 1440px wide |
| Real public RPC, read only | The export loaded live totals, verified the deployed code at block 26,712,951 and read the pool rate, with no errors |

**`play`** covers all nine modes, keyboard and pointer play, seven-palette mixing, all eight voices, SVG, JSON and theme files, an offline spell, a reload, and page widths from 320 to 1440px.

**`chain`** runs the deployed contracts on a local Anvil fork of Ethereum with a test wallet. It covers:

- switching networks, including `wallet_addEthereumChain` after an unknown-chain error, and a declined request
- minting a plane, theme and level, then a plane that uses both; each preview matched the token's own `svg()` byte for byte
- listing, buying, cancelling, cancelling to another address, burning, and refusing a purchase after the price changed
- the 35% level and theme credit, the seller's 90%, boosts, `withdraw` and `withdrawTo`
- a nine-digit balance at 320px

**`swap`** runs against the forked pool: a quote without a wallet, exact approvals to the token and Permit2, a buy, a declined and then successful sell, and invalid amounts.

**Gas.** The page sets no gas limit. Every fork transaction was sent with the wallet's estimate times 1.1, as Rainbow does, and every effect happened. The largest limit was 605,451, for a plane mint. No path that depends on `gasleft()` was found in the contracts.

## Better Interface review

| Domain | Status | Evidence |
| --- | --- | --- |
| Accessibility | Checked | axe-core on home, all studio panels, the connect sheet and all drawer tabs, with no violations; a visible focus ring at each of the home page's first Tab stops; focus returns after the drawer closes; reduced motion |
| Layout | Checked | Widths 320 to 1440px; text at 200% on home; screenshots viewed |
| Writing | Checked | Labels, errors, hints and empty states read in source |
| Typography | Checked | Five sizes, three weights, headings in descending order |
| Colors | Checked | Contrast below; axe-core measured rendered text |
| UI | Checked | Hover, pressed, focus, disabled, loading and empty states read in source; main states viewed |

Contrast computed from the tokens:

| Pair | Ratio | Needed |
| --- | --- | --- |
| Text on page | 13.88 | 4.5 |
| Muted text on page | 6.35 | 4.5 |
| Muted text on soft surface | 6.02 | 4.5 |
| Link on soft surface | 5.79 | 4.5 |
| Filled button text | 6.53 | 4.5 |
| Error text on surface | 7.19 | 4.5 |
| Control border on page | 3.35 | 3 |
| Tile outline on board | 5.19 | 3 |

### Findings, all fixed and rechecked

| Severity | Where | Problem | Fix |
| --- | --- | --- | --- |
| High | `web/src/styles.css:36` | At 320px the page was 388px wide | Columns can shrink below their content |
| High | `web/src/chain/tx.tsx:21` | A sale's result vanished with its card | Results stay in a bar in the drawer |
| Medium | `web/src/chain/Drawer.tsx:138` | The cancel form opened by itself after listing | Each form keeps its own state |
| Medium | `web/src/styles.css:95` | A nine-digit balance broke in the middle at 320px | Amounts stay on one line |
| Medium | `web/src/Controls.tsx:101`, `:162` | Two studio panels skipped a heading level | Headings follow the page's order |
| Medium | `web/src/App.tsx:17`, `:39` | Keyboard help sat outside the main landmark | Moved inside it |
| Low | `web/src/styles.css:111` | One drawer tab wrapped alone at 320px | Smaller tabs at that width |
| Low | `web/src/styles.css:112` | An earnings amount dropped below its label | The label wraps instead |
| Low | `web/src/styles.css:113` | The brand wrapped beside a connected wallet | The mark stands alone when space is short |

**Kept on purpose:** transaction buttons are disabled until their inputs are valid, although the guide prefers validating on submit. The reason is always shown beside the button.

## Not checked

- **Real wallets.** MetaMask, Rabby, Phantom and Coinbase Smart Wallet were not used. The phone links that open the site in a wallet's browser were checked for their address only.
- **Transactions on Ethereum.** All writes ran on the fork.
- **Safari and Firefox.** WebKit could not start on this machine, so phone checks used Chromium's emulation. Firefox was not tried.
- **Physical phones, screen readers, and the browser's own 200% zoom.**
- **How the sounds sound.** They play without errors; nobody listened.
- **Publication.** Pinning, the ENS name and the published copy come later.

## Known limits

- **Share image.** `og:image` is a relative path until the final domain is known. Many services need a full URL, so set it in `web/index.html` and rebuild once the domain exists.
- **Offline play** works once the page has loaded. There is no service worker, so a fresh visit needs a connection.
- **No dollar values.** The site has no dollar price source on chain.
- **No ENS names.** The network configuration lists no ENS address, so checksummed addresses are shown.
- **RPC.** Reads use the two public endpoints in the configuration and do not fall back to the wallet's own.
- **Finding tokens.** There is no indexer. The market reads the newest 48 planes first, and a button looks further back.
- **Rabby on phones** has no direct link, because its exact form could not be confirmed.
