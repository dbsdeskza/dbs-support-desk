# DBS360 Support Desktop Widget

The widget's visible title is being rebranded. The existing package identity,
installer names and update feed remain unchanged until the release migration is
ready; organisation-specific branding and ticket routing are not yet available.

## Private beta status

The separate staging project `dbs360-stage-dc9e0edc` exists, but this app is
not connected to it. Its full desktop entrypoint and release manager remain
blocked: production endpoints, installation identity and update configuration
have not yet been isolated. Do not build, distribute or install the standard
application from this worktree.
See `C:\code\beta\dbs360\docs\BETA-LOCAL.md` for current staging status and
the limited fictional-data demos.

A separate Windows local-live-test entrypoint is under development. It uses
the existing `dbs-support-desk` profile after confirmation and preserves the
existing device link. The real agent, desktop startup and sandboxed widget
have been tested with mock services and temporary profiles only; no live test
has been completed. An unpacked Windows test build is available under
`dist\local-live\win-unpacked`; its executable requires the other files in
that folder. Ticket submission, updates, startup
registration and the toolbox are disabled in this entrypoint. Remote support
and device monitoring can affect production when it is eventually run; quit
the installed widget first. The live ticket flow is not ready. Do not deploy
the beta backend.

## Local visual beta preview

This beta worktree blocks the full desktop app until production connections are
isolated. To preview the current widget layout using fictional data:

```powershell
cd C:\code\beta\dbs360-support
node scripts\beta-preview.js
```

Open `http://127.0.0.1:18790/`. The preview uses local mock data, disables
ticket submission and remote launches, and does not connect to Firebase or
external services. Select an example organisation to see different branding
and support options, including different example accent colours. Close the command window or press Ctrl+C to stop it.
The preview approximates the desktop styling; it is not the working app.
Toolbox launches are disabled in this beta until technician access is built.
This additional lock does not make the desktop app safe to start.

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
The full app is not ready. The local-live build above is a limited test, not a
release or a replacement for the installed app. The fictional-data preview
remains available separately.

## Releasing
Beta releases are disabled until staging isolation, separate identities and
private distribution are implemented and tested.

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
