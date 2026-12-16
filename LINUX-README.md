# Kalshi BTC Hotkeys on Linux

Setup takes about 10 minutes. It works on any 64-bit desktop Linux (X11 or Wayland). You also need a Kalshi account.

> **Real money.** Production mode places real orders on your Kalshi account. Try **Demo** mode first (step 4).

Other systems: [Windows](WINDOWS-README.md) · [macOS](MACOS-README.md)

---

## 1. Install Node.js 22 or newer

Check what you have with `node -v`. Distro packages are often too old. The easiest way to get a current version on
any distro is [nvm](https://github.com/nvm-sh/nvm):

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
# close and reopen the terminal, then:
nvm install 22
```

Prefer your package manager? Fedora 40+ and Arch ship a new enough `nodejs` and `npm`. On Ubuntu and Debian, use the
[NodeSource packages](https://github.com/nodesource/distributions) instead of the default `nodejs`.

## 2. Get the app and start it

```bash
git clone https://github.com/Micah-L18/kalshi-btc-hotkeys.git
cd kalshi-btc-hotkeys
npm install      # first time only
npm start
```

No Git? Download the ZIP from the repository page (**Code → Download ZIP**), extract it, and run the npm commands
inside the folder.

## 3. Make a Kalshi API key

1. Sign in at [kalshi.com](https://kalshi.com). For Demo mode, sign in at [demo.kalshi.co](https://demo.kalshi.co)
   instead (a separate account with play money).
2. Open your **account settings** and find **API keys**, then click **Create new API key**.
3. Keep the **Key ID** and the downloaded **private key file**. Kalshi shows the private key only once.

> Never share the private key. Anyone who has it can trade on your account.

## 4. Connect the app to Kalshi

1. In the app, click **API key setup** in the right-hand column to open it.
2. Paste the **Key ID**.
3. Paste the whole private key file, including the `BEGIN` and `END` lines. To copy it to the clipboard:

   ```bash
   wl-copy < ~/Downloads/your-key-file.key                       # Wayland
   xclip -selection clipboard < ~/Downloads/your-key-file.key    # X11
   ```

   Or run `cat` on the file and copy the output from the terminal.
4. Pick **Demo** or **Production (real money)**, then click **Save**.

The key is saved in `~/.config/kalshi-btc-hotkeys/config.json`. If your desktop runs a keyring (GNOME Keyring or
KWallet, which most desktops have), the private key is encrypted with it. Without a keyring the key is stored
unencrypted, in a file only your user can read.

## 5. Trade with the keyboard

The app starts **DISARMED**. Click an empty part of the window, then press **A** to arm.

| Key        | Action                                   |
|------------|------------------------------------------|
| `A` / `Esc`| Arm or disarm / disarm                   |
| `↑` / `↓`  | Buy **UP** (YES) / **DOWN** (NO)         |
| `1`-`9`    | Contracts per order                      |
| `X`        | Close your position on the coin on screen |
| `H`        | Sell half                                |

Keys pressed with `Ctrl`, `Alt` or `Super` held down never trade. Change any of this under **Settings**.
The [main README](README.md) explains how orders work.

---

## Troubleshooting

- **"The SUID sandbox helper binary was found, but is not configured correctly"** (common on Ubuntu 24.04 and
  newer): Electron's sandbox needs one of these fixes. The first is the simplest:

  ```bash
  sudo chown root:root node_modules/electron/dist/chrome-sandbox
  sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
  ```

  Repeat it after each `npm install` that updates Electron. As a last resort, `npm start -- --no-sandbox`
  turns the sandbox off.
- **Blank window or GPU errors**: try `npm start -- --disable-gpu`. On Wayland with NVIDIA, try
  `npm start -- --ozone-platform=x11`.
- **"Kalshi said 401 ... authentication_error"**: the key doesn't match the mode. Demo keys only work in **Demo**,
  and production keys only in **Production**.
- **Hotkeys do nothing**: press `A` to arm, then click outside any text box.
- **Update**: run `git pull && npm install`. Your key and settings carry over.
- **Desktop launcher**: create `~/.local/share/applications/kalshi-btc-hotkeys.desktop` with the following, replacing
  `/path/to` with where you cloned it:

  ```ini
  [Desktop Entry]
  Type=Application
  Name=Kalshi BTC Hotkeys
  Exec=sh -c "cd /path/to/kalshi-btc-hotkeys && npm start"
  Icon=/path/to/kalshi-btc-hotkeys/build/icon.png
  Terminal=false
  ```
  If you installed Node with nvm, the launcher may not find `npm`. In that case use the full path from `which npm`.
