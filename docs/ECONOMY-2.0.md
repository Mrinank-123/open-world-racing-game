# Fugitive Coast — Car Collection & Economy 2.0

The dealership, the 28-car catalogue, collection milestones and the
balancing model behind them. Everything runs on the existing career
currency, `Progress.buyCar` / `sellCar` transactions, the per-car upgrade
records and the v2 save format — no new currency, no new save schema.

## Catalogue (28 cars, fictional marques)

Legacy cars (Vesper → Halcyon) keep their exact original statistics,
prices and unlock requirements. New cars reuse the procedural body
system with two new silhouettes (`exotic` mid-engine wedge, `hyper`
long-tail) so classes look distinct, not just re-badge the same mesh.

| Class | Cars | Price band | Typical gate |
|---|---|---|---|
| Street & Starter | Vesper S6 ($0), Kestrel RS, Cobalt S, Driftline 240 | $0–11,500 | L1–3 |
| Muscle | Brutus V8, Copperhead V8, Thunderline GT500, Outlaw 440 | $9,000–54,000 | L4–8 (+ drift win) |
| Modern Sports | Meridian R, Northwind S2000, Solstice Cabrio, Ackermann M2, Kaiju GT-A (AWD), Alpen C4S (AWD) | $12,000–61,000 | L5–8 (+ Vega) |
| High-Performance | Halcyon GT, Vantara RS, Okami GT (AWD), Ferrante F8 | $42,000–148,000 | L9–10 (+ Sable) |
| Supercars | Velozza Torro, Aerion 770S, Taurino EVO (AWD) | $185,000–235,000 | L10 |
| Hypercars | Regalis Veyra (AWD), Apex One | $449,000 / $549,000 | L10 + Aurelian Cross (#49) / Kingmaker (#50) defeated |
| Special Prestige | Bastion X (SUV), Banks Sleeper, Fennec Rally, Nightjar S, Meridian Heritage | $15,000–189,000 | L6–10 (+ rivals/events) |

Full catalogue retail value: **$2,796,000** (after the balance pass that
trimmed the top end ~15%). Starting cash is $2,500 and
the Vesper S6 is free, so the first purchase (Kestrel, $5,500) lands
within the first few events.

## One-time earnings inventory (completionist run)

| Source | Cash |
|---|---|
| 50 boss first-wins (mission cash + $750 bonus each) | $323,750 |
| Boss-ladder milestone titles (10/25/49/50) | $75,000 |
| Championships, P1 (2 legacy + 5 boss titles) | $83,000 |
| Grand Tour (all 60 events) | $30,000 |
| Achievements (31 tracked) | $153,300 |
| **Pre-purchase one-time pool** (rows above) | **$665,050** |
| Collection milestones (10 / 20 / 28 cars) — rebates unlocked *by* purchases | $160,000 |
| **Total one-time incl. rebates** | **≈ $825,050** |

Boss/championship rewards are unchanged from Economy 1.0; the collection
milestones and three `carsOwned` achievements are the only new grants,
and both are once-only (milestone guard / achievement flag), so
sell-and-rebuy cycles cannot farm them. Resale refunds 35% of price, so
buy/sell churn always loses money.

Note the split: **$665,050** is available *before* buying any cars.
The $160,000 of collection milestones is a rebate stream unlocked by
purchasing 10 / 20 / 28 cars — it refunds part of spending, it does not
fund the first supercar. Repeatable income (below) is separate from
both figures.

## Repeatable earnings (post-completion)

| Activity | Payout | Limits |
|---|---|---|
| Boss rematch (Ladder replay) | 30% of first-win cash, no rep | per-race, ~3–5 min events; chaining #46–50 pays $5–7k/race |
| Open-world street events | 100% first win, then 25% | 120 s cooldown per slot; 0% after 3 wins; 364 logical events (see below) |
| Drift zones | score/6 cash + medal tiers $500/$1,200/$2,250 | per session, skill-based |
| Speed traps / long jumps | medal tiers, first-time per tier | bounded |
| Police escape (daily) | scaled to bounty, capped $1,200 | once per day |

Skilled play earns roughly **$25k–45k/hour** from repeatables (median
mission first-win is $4,650; rematches average $1,718 across the ladder
but $5–7k when chaining top bosses). No single activity pays
dramatically more than the others, and every repeatable is either
cooldown- or diminishing-factor bounded.

Generated street offers carry **logical slot identities** — event kind ×
district × one of four predefined anchors per district
(`worldSlotId` in `roads.ts`) — instead of spawn coordinates. There are
**364 logical events**: 8 standard kinds × 28 slots (7 districts ×
4 anchors) = 224, plus rival events at 28 slots × 5 rival profiles =
140. Moving the spawn point or regenerating an offer inside the same
slot shares one saved reward history, so coordinate-hopping cannot
reset the 100% → 25% → 0% curve. (Pre-patch saves keep their old
coordinate-keyed records; they simply age out of the bounded history.)

The theoretical lifetime maximum across all 364 slots is
**$1,493,100** (difficulty 5, perfect wins; $1,429,470 at realistic
endgame difficulty 4.5 — rival events alone are ~$709k of it). That
figure is not obtainable in practice: exhaustion needs 1,092 wins at
2.5–3.5 min each including travel and spawn waiting, i.e. **46–64 hours**
of dedicated farming. During a normal playthrough a player
realistically collects **≈ $100,000** (roughly $75k–160k) from generated
events — mostly first-wins encountered while roaming. The 120 s
per-slot cooldown only slows single-slot camping; rotation across
slots makes it non-binding in aggregate, so travel time and spawn
variance are the real limiters. Boss-rematch chaining ($55–85k/hr
dedicated) remains the optimal repeatable; slot farming decays to
$15–30k/hr once local first-wins are exhausted.

## Time-to-afford (cumulative earnings, from a fresh save)

| Milestone purchase | Price | When it becomes affordable |
|---|---|---|
| Kestrel RS | $5,500 | first few events |
| Sports tier (Kaiju/Alpen) | $49–61k | ~¼ through the ladder, ≈ 2–3 h |
| High-performance (Ferrante) | $148,000 | ~½ through the ladder |
| First supercar (Velozza) | $185,000 | ~⅔ through the ladder |
| Regalis Veyra | $449,000 | ladder completion with Grand Tour + modest achievements |
| Apex One | $549,000 | completion + a few hours of repeatables |
| Whole catalogue | $2,796,000 | pre-purchase pool ($665k) + collection rebates ($160k) + ~20–30 h dedicated repeatables |

## Upgrades

Six lines × 4 levels, genuine physics via `performanceStats`
(transmission → top speed, engine → acceleration, suspension → handling,
brakes, tyres → grip, nitro). Prices keep the original
$1,500/$3,500/$6,500/$10,500 ladder for every car priced at or below the
Halcyon GT ($42,000); pricier cars scale by `price / 42,000` rounded to
the nearest half, capped at 5× (Apex One final engine level: $52,500).
A full build on a starter costs $132,000; on a hypercar ≈ $660,000.

Drivetrain is real, not cosmetic: AWD launches with ×1.06 traction in
`performanceStats`, FWD ×0.97, RWD neutral — layered on top of each
 car's grip/accel/drift tuning so the classes feel different to drive.

## Anti-exploit summary

- Purchases are atomic (funds + unlock + duplicate checks before any
  mutation) and recorded in the existing purchase ledger.
- Resale at 35% makes churn loss-making.
- Collection/achievement grants are once-only.
- World-event replay factors (25%, then 0%), per-slot cooldowns and
  stable slot identities bound farming; spawn position cannot mint a
  fresh full-price event.
- Multiplayer/crew appearance sync keys off the same `carId` +
  appearance signature, so every catalogue car renders for other players.
