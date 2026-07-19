# StockLite

A lightweight inventory and sales management app built with React and Vite. Data is stored locally in the browser using `localStorage`.

## Features

- Dashboard summaries
- Products and stock adjustments
- Customers and pending balances
- Cash, credit, and partial-payment sales
- Customer payments
- Sales history and reports
- CSV exports for Excel
- JSON backup and restore
- Printable invoices

## Run in VS Code

1. Install Node.js 18 or newer.
2. Open this folder in VS Code.
3. Open the integrated terminal.
4. Run:

```bash
npm install
npm run dev
```

Open the local URL shown by Vite, usually `http://localhost:5173`.

On Windows PowerShell, if `npm.ps1` is blocked, use:

```powershell
npm.cmd install
npm.cmd run dev
```

## Build

```bash
npm run build
```

The production files will be created in `dist/`.

## Push to GitHub

```bash
git init
git add .
git commit -m "Initial StockLite app"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
git push -u origin main
```

## Data storage

Data is stored in the current browser under the key `stocklite_data_v1`. It is not stored in the GitHub repository. Use **Backup & Export → Download Backup** regularly.

## Important limitation

Because this version uses browser `localStorage`, each browser/device has separate data. For shared multi-device use, replace local storage with a hosted database and backend.

## Deploy to GitHub Pages

This project is configured for the repository name `stocklite-app`.

1. Push the complete project, including `src` and `.github/workflows/deploy.yml`, to the `main` branch.
2. In GitHub, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and wait for the deployment workflow to finish.
4. Visit `https://arslanmansha28.github.io/stocklite-app/`.
