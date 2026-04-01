# Momentum — Privacy Policy

**Last updated:** March 31, 2026

## What Momentum Does

Momentum is a Chrome extension that reads your course assignments from Canvas (instructure.com) and BYU Learning Suite (learningsuite.byu.edu), estimates how long each assignment will take, and displays a weekly planner view.

## Data Collection

**Momentum does not collect, store, or transmit any personal data to our servers.**

All processing happens locally in your browser or via direct API calls from your browser to third-party services listed below. We do not operate any backend servers that receive your data.

## Data That Stays on Your Device

- Your course and assignment data (names, due dates, descriptions) — stored in Chrome local storage only
- Your time estimates and weekly schedule — stored in Chrome local storage only
- Your session cookies — used only to authenticate with Canvas/Learning Suite on your behalf, never read or stored by the extension

## Third-Party Services

Momentum sends assignment data (titles, descriptions, due dates) directly from your browser to the **Google Gemini API** (generativelanguage.googleapis.com) to generate time estimates. This data is sent directly from your browser to Google — it does not pass through any Momentum servers. Google's use of this data is governed by [Google's API Terms of Service](https://developers.google.com/terms) and [Privacy Policy](https://policies.google.com/privacy).

No data is sent to any other third-party service.

## Permissions Explained

| Permission | Why We Need It |
|---|---|
| `storage` | Save your schedule and preferences locally in Chrome |
| `activeTab` | Detect when you're on a Canvas or Learning Suite page |
| `cookies` | Authenticate with Canvas and Learning Suite using your existing login session |
| Host access to `*.instructure.com` | Read your course and assignment data from Canvas |
| Host access to `learningsuite.byu.edu` | Read your course and assignment data from BYU Learning Suite |
| Host access to `generativelanguage.googleapis.com` | Send assignment data to Google Gemini for time estimation |

## Changes to This Policy

If we add features that transmit data to our own servers (such as anonymous feedback collection to improve estimates), we will update this policy and notify users before any such change takes effect.

## Contact

For questions about this privacy policy, contact: taylorcardenas@gmail.com
