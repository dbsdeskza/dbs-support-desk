# DBS360 Support Desktop Widget

The widget's visible title is being rebranded. The existing package identity,
installer names and update feed remain unchanged until the release migration is
ready; organisation-specific branding and ticket routing are not yet available.

## Prerequisites
- Node.js (v14+ recommended)
- npm
- OpenAI API Key

## Setup
1. Clone the repository
2. Run `npm install`
3. Set OpenAI API Key:
   - Create a `.env` file in the root directory
   - Add `OPENAI_API_KEY=your_actual_openai_api_key_here`
   - **IMPORTANT: Never share or commit your API key**

## Running the Application
- Development: `npm start`
- Windows build: `npm run build:win`
- `1 - Demo App.bat` starts the limited beta widget from the separate beta
  worktrees using local Firebase emulators and fictional data. It requires the
  beta worktrees, Node.js, Electron, Firebase CLI and Java. Pairing is simulated;
  tickets, remote connections, toolbox and updates are unavailable. The DBS360
  desktop demo remains unavailable.
- `2 - Real Data.bat` asks for confirmation and starts the current source with
  live services. Enrolled devices may contact live services automatically.

## Releasing
Double-click `release.bat` or run `npm run release` on Windows. The manager
shows the changes and asks for confirmation before committing them. It builds
Windows locally and macOS using GitHub Actions, verifies both platforms'
artifacts, and publishes a draft GitHub release only after confirmation.
The macOS workflow requires the existing QuickSupport build-assets release
and uploads only to an already-created version release.
The public downloads page automatically selects the latest published release.
The manager checks that the page supports this and verifies the published
Windows and macOS download assets. If the post-publication check fails, check
GitHub before retrying: the release may already be live.

Run the DBS360 release manager separately to deploy its Cloud Functions;
publish those monitor fixes before users re-enrol devices. If a release stops
after its draft is created, select the resume option on the same clean commit.
Git, Node.js, installed dependencies and an authenticated GitHub CLI are required.

## Features
- 🤖 TeamViewer Quick Support Download
- 📋 Ticket Logging System
- 🌐 AI-Powered Support Assistant

## Security Notes
- SMTP credentials are configured
- OpenAI API key is stored in `.env`
- `.gitignore` prevents sensitive files from being committed
- Use environment variables for all sensitive information

## Troubleshooting
- Ensure all dependencies are installed
- Verify `.env` file contains a valid OpenAI API key
- Check console for any error messages
- Verify network connectivity
