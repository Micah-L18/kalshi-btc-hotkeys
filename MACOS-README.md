# Kalshi BTC Hotkeys on macOS

Setup takes about 10 minutes. You need macOS 12 (Monterey) or newer, on Apple Silicon or Intel, and a Kalshi account.

> **Real money.** Production mode places real orders on your Kalshi account. Try **Demo** mode first (step 4).

There's no ready-made Mac app yet, so you run it from source. That takes one tool (Node.js) and two commands.

Other systems: [Windows](WINDOWS-README.md) · [Linux](LINUX-README.md)

---

## 1. Install Node.js

Download the **LTS** installer (version 22 or newer, the `.pkg` file) from [nodejs.org](https://nodejs.org),
open it, and click through with the default options.

Already use Homebrew? `brew install node` works too.

To check: open **Terminal** (`Cmd+Space`, type `Terminal`, press Enter) and run `node -v`. It should print
`v22` or higher.

## 2. Get the app

On the [repository page](https://github.com/Micah-L18/kalshi-btc-hotkeys), click **Code → Download ZIP**.
Safari unzips it into `Downloads/kalshi-btc-hotkeys-main`. Then, in Terminal:

```bash
cd ~/Downloads/kalshi-btc-hotkeys-main
npm install      # first time only, takes a minute
npm start
```

(With Git: `git clone https://github.com/Micah-L18/kalshi-btc-hotkeys.git && cd kalshi-btc-hotkeys`, then the two
npm commands.)

From then on, open Terminal and run `cd ~/Downloads/kalshi-btc-hotkeys-main && npm start` to start the app.
Closing that Terminal window closes the app.

**Tip:** move the folder somewhere permanent, such as your home folder, before you start using it, and change the
`cd` path to match.

## 3. Make a Kalshi API key

1. Sign in at [kalshi.com](https://kalshi.com). For Demo mode, sign in at [demo.kalshi.co](https://demo.kalshi.co)
   instead (a separate account with play money).
2. Open your **account settings** and find **API keys**, then click **Create new API key**.
3. Keep the **Key ID** it shows, and the **private key file** it downloads. Kalshi shows the private key only once.

> Never share the private key. Anyone who has it can trade on your account.

## 4. Connect the app to Kalshi

1. In the app, click **API key setup** in the right-hand column to open it.
2. Paste the **Key ID**.
3. Copy the private key file to the clipboard. In Terminal, run this, using your file's real name:

   ```bash
   pbcopy < ~/Downloads/your-key-file.key
   ```

   Then click the **Private key** box and press `Cmd+V`. (Or open the file in TextEdit and copy all of it,
   including the `BEGIN` and `END` lines.)
4. Pick **Demo** or **Production (real money)**, then click **Save**.

**Keychain prompt:** macOS may ask whether the app can use your keychain ("Electron Safe Storage" or similar).
Click **Always Allow**. The app keeps your private key encrypted in your login keychain.
The settings file is `~/Library/Application Support/kalshi-btc-hotkeys/config.json`.

## 5. Trade with the keyboard

The app starts **DISARMED**. Click an empty part of the window, then press **A** to arm.

| Key        | Action                                   |
|------------|------------------------------------------|
| `A` / `Esc`| Arm or disarm / disarm                   |
| `↑` / `↓`  | Buy **UP** (YES) / **DOWN** (NO)         |
| `1`-`9`    | Contracts per order                      |
| `X`        | Close your position on the coin on screen |
| `H`        | Sell half                                |

Keys pressed with `Cmd`, `Ctrl` or `Option` held down never trade. Change any of this under **Settings**.
The [main README](README.md) explains how orders work.

---

## Troubleshooting

- **`command not found: npm`**: Node.js isn't installed, or Terminal was open before you installed it. Close
  Terminal, open it again, and retry.
- **`npm install` fails with permissions errors**: don't use `sudo`. Make sure you're inside the app folder (the one
  that contains `package.json`) and that the folder belongs to you.
- **"Kalshi said 401 ... authentication_error"**: the key doesn't match the mode. Demo keys only work in **Demo**,
  and production keys only in **Production**. Paste both again and click **Save**.
- **Hotkeys do nothing**: press `A` to arm, then click outside any text box.
- **Update**: download the ZIP again (or run `git pull`), then run `npm install` and `npm start`. Your key and
  settings carry over.
- **Uninstall**: delete the folder, plus `~/Library/Application Support/kalshi-btc-hotkeys` if you also want to
  remove your saved key.
