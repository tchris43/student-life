no auth for MVP... we will just let them go to canvas/LS and scrape the data. We *are* going to call gemini studio with a shared API key. This key will be open and exposed in the app. Given that MVP is just going to 10 users who we know, we are OK with that.

In the future however, we may use a custom magic link flow. We can have the user land on one of the BYU pages that our extension has access to and fetch the JWT from the URL. Then we *feel* like you are logged in using the byu email, but that is really just for our benefit. We get the full validation of the email by requiring it to be a magic link (they need to open it) and we get some association that they really are a student. Maybe this is unnescessary if we can find a publicly signed unencrypted token on one of the BYU pages that we can use to validate the user. 

Here is an image of a custom flow we might consider.

![alt text](WIN_20260223_11_13_29_Pro.jpg)

Please read and sythesize the leftmost diagram and just leave that design below here (no code, just the design):

## Magic Link Auth Flow (Leftmost Diagram)

**Actors:** User → Extension (Ext) → GCP (Cloud Function) → back to Extension

### Flow

1. **User** opens the **Extension**
2. **Extension** calls **GCP** Cloud Function to request an **access token** (or session)
3. **GCP** Cloud Function generates a **magic link** and sends it back
4. **Extension** tells the User: **"get link"** — the user receives the magic link (e.g., via email or displayed in-app)
5. **User** clicks / **uses the link**
6. **Extension** intercepts the navigation and **extracts the JWT from the URL**
7. **Extension** now holds a valid **JWT**
8. The **JWT** is sent to **GCP** on subsequent requests, where the Cloud Function validates it
9. GCP Cloud Function uses **IAM** to authorize access to **Vertex AI** (and other GCP resources) on behalf of the validated user

### Key Properties
- The **Extension** never handles raw credentials — it only captures a JWT from a URL
- **GCP Cloud Function** acts as the gatekeeper: it issues magic links, validates JWTs, and proxies AI requests
- **Vertex AI** access is controlled via **IAM** at the GCP project level — the Cloud Function's service account has the `Vertex AI User` role
- The user identity is tied to whoever can open the magic link (email-based verification)


Include pictures below:

### Diagram 1: Magic Link Auth Sequence (Left Side of Board)

```mermaid
sequenceDiagram
    participant User
    participant Ext as Extension
    participant GCP as GCP Cloud Function

    User->>Ext: Opens extension
    Ext->>GCP: Request access / session
    GCP-->>Ext: Returns magic link
    Ext-->>User: "Get link" (email or in-app)
    User->>User: Clicks / uses link
    User->>Ext: Navigation with JWT in URL
    Ext->>Ext: Extracts JWT from URL
    Note over Ext: Extension now holds JWT
    Ext->>GCP: Subsequent requests with JWT →
    GCP->>GCP: Validates JWT
    GCP->>GCP: IAM → Vertex AI access
```

### Summary of All Board Ideas

| Area | Concept | MVP? | Future? |
|------|---------|------|---------|
| **Auth** | No auth — shared API key exposed in extension | ✅ | |
| **Auth** | Magic link flow → JWT → Cloud Function proxy | | ✅ |
| **GCP** | Vertex AI behind IAM, accessed via Cloud Functions | | ✅ |
| **GCP** | Cloud Function validates JWT, proxies AI calls | | ✅ |
| **BYU** | Scrape Canvas/LS using user's browser cookies | ✅ | |
| **BYU** | Extract signed token from CAS/BYU page for identity | | ✅ |
| **Identity** | GUID/UUID as user identifier (BYU-issued) | | ✅ |
