# Momentum — Privacy Policy

**Last updated:** April 20, 2026

## What Momentum Does

Momentum is a Chrome extension that reads your course assignments from Canvas (instructure.com) and BYU Learning Suite (learningsuite.byu.edu), estimates how long each assignment will take, and displays a weekly planner view.

## Data Collection

Momentum does not store any of your personal data on our infrastructure. When the extension needs to generate time estimates, assignment data is transmitted through a Momentum-operated proxy service (described below) on its way to Google's Gemini API. The proxy does not retain this data after the request completes.

## Data That Stays on Your Device

- Your course and assignment data (names, due dates, descriptions) — stored in Chrome local storage only
- Your time estimates and weekly schedule — stored in Chrome local storage only
- Your session cookies — used only to authenticate with Canvas/Learning Suite on your behalf, never read or stored by the extension

## Third-Party Services

### Momentum Proxy Service (Cloudflare Workers)

Assignment data (titles, descriptions, due dates, syllabus text) is sent from your browser to a Momentum-operated proxy hosted on Cloudflare Workers (`momentum-estimator.tchris.workers.dev`). The proxy forwards the request to Google's Gemini API, attaches an API key we manage, and returns Google's response back to your browser.

**What the proxy does:**
- Forwards your request to Google Gemini
- Attaches our Gemini API key to authenticate the request
- Returns the response to your extension

**What the proxy does NOT do:**
- Store your assignment data, estimates, or any request bodies
- Log request contents to persistent storage
- Share your data with any party other than Google Gemini

As with any internet-hosted service, Cloudflare (our infrastructure provider) processes standard network metadata — IP address, request timestamp, response status — for the purpose of routing traffic and preventing abuse. This is governed by [Cloudflare's Privacy Policy](https://www.cloudflare.com/privacypolicy/).

### Google Gemini API

After the proxy forwards your request, the assignment data reaches Google's Gemini API (`generativelanguage.googleapis.com`), which generates the time estimates. Google's use of this data is governed by [Google's API Terms of Service](https://developers.google.com/terms) and [Privacy Policy](https://policies.google.com/privacy).

No data is sent to any other third-party service.

## Permissions Explained

| Permission | Why We Need It |
|---|---|
| `storage` | Save your schedule and preferences locally in Chrome |
| `activeTab` | Detect when you're on a Canvas or Learning Suite page |
| `cookies` | Authenticate with Canvas and Learning Suite using your existing login session |
| Host access to `*.instructure.com` | Read your course and assignment data from Canvas |
| Host access to `learningsuite.byu.edu` | Read your course and assignment data from BYU Learning Suite |
| Host access to `momentum-estimator.tchris.workers.dev` | Send assignment data to the Momentum proxy for time estimation |

## Changes to This Policy

If we add features that change how your data is handled (such as persistent storage of assignments on our servers, anonymous feedback collection, or new third-party integrations), we will update this policy and notify users before any such change takes effect.

## Contact

For questions about this privacy policy, contact: taylorcardenas@gmail.com
