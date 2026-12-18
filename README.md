# Kalshi BTC Hotkeys

Minimal Electron app for betting on Kalshi's 15-minute Bitcoin up-or-down markets (series `KXBTC15M`) and Ethereum ones (series `KXETH15M`) with the keyboard.

The screen shows, for the coin you pick: the price against the interval's start, the model's projection next to
Kalshi's own odds, your open position and profit or loss, a chart of this interval (price, likely range, order book,
largest orders, trade volume, your entries), order volume, and how confident the projection is, based on how often
similar readings were right before.
Chart and model data come read-only from BTC.MicahTML.com or ETH.MicahTML.com; prices, positions and orders come
straight from Kalshi.

The Bitcoin / Ethereum switch at the top picks the coin. Everything follows it: the Kalshi market and live prices,
the charts, positions, the hotkeys and X-to-close.
Switching always disarms. The app remembers the last coin.

Works on Windows, Linux and macOS.

## Setup guides

Step-by-step instructions, from download to first trade, plus troubleshooting:

| System  | Guide                                  | How it runs                         |
|---------|----------------------------------------|-------------------------------------|
| Windows | **[WINDOWS-README.md](WINDOWS-README.md)** | Download one `.exe`, double-click   |
| macOS   | **[MACOS-README.md](MACOS-README.md)**     | Install Node.js, then `npm start`   |
| Linux   | **[LINUX-README.md](LINUX-README.md)**     | Install Node.js, then `npm start`   |

## Start

**Windows, no install:** download `Kalshi-BTC-Hotkeys-<version>.exe` from the
[Releases page](https://github.com/Micah-L18/kalshi-btc-hotkeys/releases) and double-click it. The file is not
code-signed, so Windows SmartScreen shows "Windows protected your PC" the first time: click "More info", then
"Run anyway". It takes a few seconds to open.

**From source (any system):** install [Node.js](https://nodejs.org) 22 or newer, then in this folder:

    npm install   # first time only
    npm start

To build the Windows .exe yourself, run `npm run dist` on Windows; it lands in `dist/`.

## Setup

1. Create an API key on Kalshi (Account -> API keys). Save the Key ID and the private key file.
2. Open "API key setup", paste the Key ID and the full private key PEM, choose Production or Demo, click Save.
   Keys are stored only on this machine in the app's data folder (`config.json` in `%APPDATA%\kalshi-btc-hotkeys`
   on Windows, `~/.config/kalshi-btc-hotkeys` on Linux, `~/Library/Application Support/kalshi-btc-hotkeys` on macOS),
   the private key encrypted with the OS key store when available (Windows does this with your Windows login). RSA (RSA-PSS SHA-256) and Ed25519 keys both work.

## Hotkeys

| Key        | Action                                        |
|------------|-----------------------------------------------|
| A          | Arm / disarm trading (starts DISARMED)        |
| Esc        | Disarm                                        |
| Arrow Up   | Buy UP (YES) on the current market            |
| Arrow Down | Buy DOWN (NO) on the current market           |
| 1-9        | Set contract count                            |

Hotkeys are ignored while typing in a text field. Click the page background first.

## How orders work

- The market is the open KXBTC15M market closing soonest; it rolls to the next one automatically.
- Orders are immediate-or-cancel limit orders at the current best ask (POST /trade-api/v2/portfolio/events/orders).
  UP = `side: bid` at the YES ask; DOWN = `side: ask` at 1 - NO ask (i.e. buying NO). Nothing is left resting;
  if the price moved, you may get a partial or zero fill, shown in the Orders log.
- Shows market, YES/NO asks, countdown, balance and positions for the coin on screen.
- Kalshi requests are kept light to avoid 429 errors: prices come from the WebSocket feed when it is live (market
  re-read every 15s), or from polling every 3s when it is not; balance and positions every 5s, sooner after a fill;
  fills only when positions change. Only the coin on screen is polled. On a 429 the app waits out Retry-After
  (or a doubling backoff up to 60s) before asking again.

Real money in Production mode. Use Demo (demo.kalshi.co keys) to try it first.

## History tab

Your bets on the 15-minute Bitcoin and Ethereum markets, one row per market: which side, how many contracts, average
entry, how it ended (sold, won or lost at settlement, or still open), the market's result, fees and profit or loss after
trading fees. Pick Today, 7 days or 30 days and one or both coins; the summary shows net profit or loss, win rate,
average per bet and fees, with a running total chart. It is built from your Kalshi fills (read only) and refreshes
every 20 seconds while the tab is open, and soon after each fill.

## Past intervals on the chart

Step back with **◀ Earlier** / **Later ▶** above the chart (up to 30 days), click one of the "Last 5 intervals" chips,
or click any row on the History tab. The chart then shows that interval: the price as 1-minute candles (from
Coinbase's public data, with the finer path on top for the last hour), Kalshi's target price, which way the market
went, and every buy and sell you made, marked where it happened with price, contracts and time. The row above the
chart shows your result on that market after fees. **Back to live** returns. The hotkeys always trade the live
market, whatever the chart shows.

On the live chart, "My trades" now marks your sells as well as your buys.

**Resting within:** pick $10, $25, $50, $100 or $250 in the Order volume panel. The total counts resting orders within
that distance of the price, and the range is drawn on the live chart (with the "Book now" layer on).
**To target** counts the orders between the price and the interval's target instead: buys when the target is below the
price, sells when it is above (the other side is shown faded, for the same distance). The feed counts up to $1,000 away.

## Today and the daily limit

The **Today** box in the header shows your profit or loss on the 15-minute markets since midnight (this computer's
clock), after fees, and the percent of what your account was worth at midnight. Anything still open counts at what you
could sell it for right now (best bid). A market counts for the day it closes.

The daily limit (Settings, off by default) stops new bets for the rest of the day once today is down or up a set
percent, for example down 10% or up 20%. Leave either box empty for no limit that way.
- Only Buy Up and Buy Down are blocked, by any key or custom action. Selling, closing and auto cash-out keep working.
- The check runs just before an order is sent. If the limit is on and today's result can't be loaded, the bet is
  refused rather than sent unchecked.
- Once hit it stays hit until midnight, even after a restart. Changing the numbers in Settings starts the check over.

## Settings (button in the header)
- Remap every hotkey (Buy Up, Buy Down, Close, Arm/disarm, Disarm, the nine contract presets, custom actions) to any key. A key can only do one thing; the panel refuses duplicates.
- Contracts: what each preset key sets (1 to 500 per order) and the contracts at start (default 1).
- Custom actions: sell a percent of the position (default: Sell half on H), sell a number of contracts, buy Up/Down a fixed number, close all. Sells are reduce-only, immediate-or-cancel, current market of the coin on screen only.
- Auto cash-out: off by default. When on, fires only while armed and only on the chosen coin while it is on screen; closes the current position once when it is up the set number of points: the best bid you could sell at now,
  minus your average entry price, in cents per contract (bought at 40c with a 10-point target, it sells at a 50c bid).
  Before fees. An auto cash-out saved by version 0.1.1 or earlier (set in dollars) comes back switched off: set the points and turn it on again.
- Daily limit: see [Today and the daily limit](#today-and-the-daily-limit).
- Opening, saving or resetting settings disarms; hotkeys are off while the panel is open; typing in any field never triggers a hotkey. Saved in the app's local storage; "Reset to defaults" restores the original keys.

## Keys and privacy

No API keys are included in this repository. Each user enters their own Kalshi Key ID and private key in the app;
they are saved only on that machine (outside this folder) and are never committed. Do not add `.env`, `*.pem`
or `config.json` files to the repo; `.gitignore` excludes them.
