# Kalshi BTC Hotkeys on Windows

Setup takes about 5 minutes. You need Windows 10 or 11 (64-bit) and a Kalshi account.

> **Real money.** Production mode places real orders on your Kalshi account. Try **Demo** mode first (step 3).

- [1. Get the app](#1-get-the-app)
- [2. Make a Kalshi API key](#2-make-a-kalshi-api-key)
- [3. Connect the app to Kalshi](#3-connect-the-app-to-kalshi)
- [4. Trade with the keyboard](#4-trade-with-the-keyboard)
- [Updating, moving and uninstalling](#updating-moving-and-uninstalling)
- [Troubleshooting](#troubleshooting)
- [Run from source instead (advanced)](#run-from-source-instead-advanced)

Other systems: [macOS](MACOS-README.md) · [Linux](LINUX-README.md)

---

## 1. Get the app

1. Go to the [Releases page](https://github.com/Micah-L18/kalshi-btc-hotkeys/releases/latest).
2. Under **Assets**, click **`Kalshi-BTC-Hotkeys-<version>.exe`** to download it.
3. Move it somewhere you'll find it again, such as your Desktop or `Documents`.
4. Double-click it.

You don't install anything. The `.exe` is the whole app.

### "Windows protected your PC"

The first time you open it, Windows SmartScreen will probably show a blue box saying **"Windows protected your PC"**.
This happens because the app isn't signed with a paid code-signing certificate. It doesn't mean the app is harmful.

1. Click **More info**.
2. Click **Run anyway**.

Windows only asks once for each version.

If your browser blocks the download ("isn't commonly downloaded"), open your downloads list, click the `...`
next to the file, and choose **Keep** (Edge: **Keep anyway**).

> **Opening is slow?** The portable `.exe` unpacks itself every time it starts, so allow 3 to 10 seconds
> before the window appears. Don't double-click it again while you wait.

**Tip:** once the app is open, right-click its icon on the taskbar and choose **Pin to taskbar**.

---

## 2. Make a Kalshi API key

The app uses an API key to see your balance and place orders. Your Kalshi password never goes into the app.

1. Sign in at [kalshi.com](https://kalshi.com). For Demo mode, sign in at [demo.kalshi.co](https://demo.kalshi.co)
   instead (a separate account with play money).
2. Open your **account settings** and find **API keys**.
3. Click **Create new API key** and give it a name such as `hotkeys`.
4. Kalshi shows a **Key ID** (letters and numbers with dashes) and downloads a **private key file**.
   - Copy the **Key ID** somewhere safe, for example a password manager.
   - Keep the **private key file**. Kalshi shows it only once. If you lose it, delete that key and make a new one.

> Never share the private key or post it anywhere. Anyone who has it can trade on your account.

---

## 3. Connect the app to Kalshi

1. In the app, click **API key setup** in the right-hand column to open it.
2. **Key ID:** paste the Key ID from step 2.
3. **Private key:** open the private key file in Notepad. To do that, right-click the file, choose **Open with**,
   then **Notepad** (you may need to click **Choose another app** first). Press `Ctrl+A`, then `Ctrl+C`, and paste
   it into the box with `Ctrl+V`.
   Copy **everything**, including the `-----BEGIN ... PRIVATE KEY-----` and `-----END ... PRIVATE KEY-----` lines.
4. Pick **Demo** (play money, for keys made on demo.kalshi.co) or **Production (real money)**.
5. Click **Save**.

Within a few seconds your balance appears and the live feed connects. If you see an error instead, see
[Troubleshooting](#troubleshooting).

**Where your key is stored:** only on this PC, in `%APPDATA%\kalshi-btc-hotkeys\config.json`. Windows encrypts the
private key with your Windows login, so another Windows user, or someone who copies the file to another PC,
can't read it. It is never sent anywhere except to sign your requests to Kalshi.

---

## 4. Trade with the keyboard

The app always starts **DISARMED**, so no key places an order until you arm it.

1. Pick **Bitcoin** or **Ethereum** at the top.
2. Click an empty part of the window so that no text box has focus. Hotkeys are ignored while you're typing.
3. Press **A** to arm. The button turns from **DISARMED** to armed.

| Key        | Action                                    |
|------------|-------------------------------------------|
| `A`        | Arm / disarm                              |
| `Esc`      | Disarm                                    |
| `↑`        | Buy **UP** (YES) on the current 15-minute market   |
| `↓`        | Buy **DOWN** (NO) on the current 15-minute market  |
| `1`-`9`    | Set how many contracts each order buys    |
| `X`        | Close your position on the coin on screen |
| `H`        | Sell half of your position                |

Keys pressed with `Ctrl`, `Alt` or `Win` held down never trade, so Windows shortcuts are safe.

Orders are immediate-or-cancel at the current best price. Nothing is left waiting on the order book. If the price
moved, you may get a partial fill or none; the **Orders** log shows exactly what happened.

To change any key, the contract sizes, or to turn on auto cash-out, click **Settings** at the top right. See the
[main README](README.md#settings-button-in-the-header) for every option.

---

## Updating, moving and uninstalling

- **Update:** download the new `.exe` from the [Releases page](https://github.com/Micah-L18/kalshi-btc-hotkeys/releases/latest)
  and delete the old one. Your key and settings carry over.
- **Move:** you can put the `.exe` in any folder. Your key and settings don't live next to it.
- **Uninstall:** delete the `.exe`. To also remove your saved key and settings, press `Win+R`, type
  `%APPDATA%\kalshi-btc-hotkeys`, press Enter, and delete that folder.
- **New PC:** you'll need to paste the private key again, because the saved copy only unlocks on the PC that
  saved it.

---

## Troubleshooting

**Nothing happens when I press a key.**
Check that the app says armed (press `A`), then click an empty part of the window. While the cursor is in the
Key ID box, the private key box or a settings field, keys type text instead of trading.

**"Kalshi said 401 ... authentication_error".**
The Key ID and private key don't match, or they don't match the mode you picked. Demo keys (made on demo.kalshi.co)
only work in **Demo**, and production keys only in **Production**. Paste both again and click **Save**.

**"the saved private key will not load" / the key won't save.**
Part of the key is missing. Open the file in Notepad again, use `Ctrl+A` so nothing is left out, and paste the
whole thing. The app repairs lost line breaks itself, but it can't recover missing characters.

**"429 Kalshi rate limit - waiting Ns".**
Kalshi asked the app to slow down. It waits and carries on by itself, and the screen keeps the last good numbers
meanwhile.

**The live feed says "down" or "needs your API key".**
The app falls back to checking prices every 3 seconds, so you can still trade. The feed reconnects by itself.
If it never connects, check that your firewall or antivirus allows the app to reach `kalshi.com`.

**Antivirus deletes or quarantines the `.exe`.**
Some antivirus tools flag any unsigned app. Restore it from quarantine and allow it, or
[run from source](#run-from-source-instead-advanced) instead.

**The window opens blank or white.**
Close it and start it again. If that keeps happening, update your graphics driver.

---

## Run from source instead (advanced)

Use this if you'd rather not run a downloaded `.exe`, or you want to change the code.

1. Install **Node.js 22 or newer** (the LTS version) from [nodejs.org](https://nodejs.org), keeping the default
   options. Or, in a terminal: `winget install OpenJS.NodeJS.LTS`
2. Get the code: on the [repository page](https://github.com/Micah-L18/kalshi-btc-hotkeys) click
   **Code → Download ZIP**, then right-click the ZIP and choose **Extract All**.
   (With Git: `git clone https://github.com/Micah-L18/kalshi-btc-hotkeys.git`)
3. Open the extracted folder, right-click an empty area inside it, and choose **Open in Terminal**.
4. Run:

   ```powershell
   npm install
   npm start
   ```

   Run `npm install` only the first time, and again after updating the code. After that, `npm start` is all you need.

**"npm.ps1 cannot be loaded because running scripts is disabled on this system"**:
PowerShell blocks npm's script by default. Either use `npm.cmd install` and `npm.cmd start`, or allow scripts for
your account once with:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

**Build your own `.exe`:** run `npm run dist`. It appears in the `dist` folder as
`Kalshi-BTC-Hotkeys-<version>.exe`.

The source version and the `.exe` share the same saved key and settings.
