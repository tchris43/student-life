# Summit (LearnHarder) -- API Cost Estimates

**Date:** March 27, 2026
**Authors:** Claude-assisted estimate for Taylor & Scott
**Status:** DRAFT -- Verify all prices against current docs before making billing decisions.

> **Important:** These prices are based on publicly available Anthropic and Google pricing
> as of March 2026. Models and prices change frequently. Confirm at:
> - https://platform.claude.com/docs/en/docs/about-claude/pricing
> - https://ai.google.dev/pricing

---

## 1. Claude API Pricing (per 1M tokens)

| Model | Input | Output | Cache Write (5-min) | Cache Write (1-hr) | Cache Read |
|---|---|---|---|---|---|
| **Claude Sonnet 4.5 / 4.6** | $3.00 | $15.00 | $3.75 | $6.00 | $0.30 |
| **Claude Haiku 4.5** | $1.00 | $5.00 | $1.25 | $2.00 | $0.10 |
| Claude Opus 4.5 / 4.6 (ref) | $5.00 | $25.00 | $6.25 | $10.00 | $0.50 |
| Claude Haiku 3.5 (legacy) | $0.80 | $4.00 | $1.00 | $1.60 | $0.08 |

**Batch API** (async, non-realtime): 50% discount on all models.

**Key takeaway:** Haiku 4.5 is ~3x cheaper than Sonnet on input and ~3x on output. Opus 4.5/4.6 is now much more affordable at $5/$25 (down from $15/$75 for Opus 3) but still 5x more expensive than Haiku on input -- likely overkill for a consumer learning tool.

### Prompt Caching -- Critical for Summit

Anthropic offers **prompt caching** with two duration tiers:

| Cache operation | Multiplier | Duration |
|---|---|---|
| 5-minute cache write | 1.25x base input price | Valid for 5 minutes |
| 1-hour cache write | 2x base input price | Valid for 1 hour |
| Cache read (hit) | 0.1x base input price | Same as preceding write |

For Summit, where the same ~3,000-token system prompt is sent on every exchange within a session, caching is a major cost saver. The **5-minute cache** is ideal for interactive tutoring sessions (exchanges happen within seconds/minutes of each other).

- First call: pay 1.25x write price for the system prompt
- Subsequent calls: pay 0.1x cache-read price (90% discount vs normal input)
- A 5-minute cache pays for itself after just **one** cache read

---

## 2. Cost Per Learning Session

### Assumptions

| Parameter | Low estimate | High estimate |
|---|---|---|
| System prompt | 3,000 tokens | 3,000 tokens |
| Student message (avg) | 100 tokens | 200 tokens |
| AI response (avg) | 200 tokens | 400 tokens |
| Exchanges per session | 10 | 30 |
| Session length | ~15 min | ~30 min |

### Token math: conversation history grows each call

Each API call sends the full conversation history. For exchange N:
- **Input tokens** = system_prompt + sum of all prior (student + AI) messages + current student message
- **Output tokens** = AI response for that exchange

#### Cumulative input tokens across a full session

For N exchanges with avg student message `s` and avg AI response `r`, and system prompt `P`:

Total input tokens = sum over i=1..N of [ P + i*s + (i-1)*r ]
                   = N*P + s*N*(N+1)/2 + r*N*(N-1)/2

Total output tokens = N * r

**Low scenario (10 exchanges, 100/200 tokens):**
- Total input = 10*3000 + 100*10*11/2 + 200*10*9/2 = 30,000 + 5,500 + 9,000 = **44,500 input tokens**
- Total output = 10 * 200 = **2,000 output tokens**

**High scenario (30 exchanges, 200/400 tokens):**
- Total input = 30*3000 + 200*30*31/2 + 400*30*29/2 = 90,000 + 93,000 + 174,000 = **357,000 input tokens**
- Total output = 30 * 400 = **12,000 output tokens**

### Cost per session (WITHOUT prompt caching)

| Scenario | Model | Input cost | Output cost | **Total** |
|---|---|---|---|---|
| Low (10 exchanges) | Haiku 4.5 | $0.045 | $0.010 | **$0.05** |
| Low (10 exchanges) | Sonnet 4.5 | $0.134 | $0.030 | **$0.16** |
| Low (10 exchanges) | Opus 4.5 | $0.223 | $0.050 | **$0.27** |
| High (30 exchanges) | Haiku 4.5 | $0.357 | $0.060 | **$0.42** |
| High (30 exchanges) | Sonnet 4.5 | $1.071 | $0.180 | **$1.25** |
| High (30 exchanges) | Opus 4.5 | $1.785 | $0.300 | **$2.09** |

### Cost per session (WITH prompt caching, 5-minute duration)

With caching, the system prompt (3,000 tokens) is charged at 1.25x on the first call. The remaining N-1 calls pay the cache-read rate (0.1x base price).

Savings on system prompt input:
- Without caching: N * 3,000 tokens at full price
- With caching: 1 * 3,000 at 1.25x write price + (N-1) * 3,000 at 0.1x cache-read price

| Scenario | Model | Estimated total | **Savings vs no-cache** |
|---|---|---|---|
| Low (10 exchanges) | Haiku 4.5 | **$0.03** | ~40% |
| Low (10 exchanges) | Sonnet 4.5 | **$0.09** | ~44% |
| Low (10 exchanges) | Opus 4.5 | **$0.15** | ~44% |
| High (30 exchanges) | Haiku 4.5 | **$0.34** | ~19% |
| High (30 exchanges) | Sonnet 4.5 | **$1.02** | ~18% |
| High (30 exchanges) | Opus 4.5 | **$1.70** | ~19% |

Note: caching saves more in short sessions where the system prompt dominates. In long sessions, the growing conversation history dominates cost.

---

## 3. Monthly Cost Per Student

Assuming 3-5 sessions per week (13-22 sessions/month):

| Scenario | Model | Sessions/mo | **Monthly cost** |
|---|---|---|---|
| Light use (low, 3/wk) | Haiku 4.5 + caching | 13 | **$0.39** |
| Light use (low, 3/wk) | Sonnet 4.5 + caching | 13 | **$1.17** |
| Light use (low, 3/wk) | Opus 4.5 + caching | 13 | **$1.95** |
| Moderate (mid, 4/wk) | Haiku 4.5 + caching | 17 | **$3.15** |
| Moderate (mid, 4/wk) | Sonnet 4.5 + caching | 17 | **$8.67** |
| Moderate (mid, 4/wk) | Opus 4.5 + caching | 17 | **$15.73** |
| Heavy use (high, 5/wk) | Haiku 4.5 + caching | 22 | **$7.48** |
| Heavy use (high, 5/wk) | Sonnet 4.5 + caching | 22 | **$22.44** |
| Heavy use (high, 5/wk) | Opus 4.5 + caching | 22 | **$37.40** |

### Unit economics summary

| Model | Realistic monthly range per student |
|---|---|
| **Haiku 4.5** | **$0.40 - $7.50** |
| **Sonnet 4.5** | **$1.20 - $22.00** |
| **Opus 4.5** | **$2.00 - $37.50** |

**Recommendation:** Start with Haiku 4.5 for most interactions. Use Sonnet selectively for complex explanations or when Haiku quality is insufficient. A hybrid approach (Haiku default, Sonnet on-demand) could land around **$1-8/student/month**. Opus 4.5/4.6 is now affordable enough ($5/$25) to consider for occasional high-stakes interactions if needed.

---

## 4. Anthropic Subscriptions vs API Billing

**API billing is completely separate from Claude Pro/Max/Team subscriptions.**

- **Claude Pro** ($20/month) -- gives access to claude.ai chat interface with higher limits. Zero API credits.
- **Claude Max** ($100/month) -- expanded claude.ai usage. Zero API credits.
- **Claude Team** ($30/user/month) -- team workspace on claude.ai. Zero API credits.

**For Summit, you must use the API (console.anthropic.com) with pay-as-you-go billing.** Subscriptions are irrelevant to your product costs.

API billing:
- Credit card on file, billed monthly for actual usage
- Usage limits can be set to avoid surprises
- Rate limits vary by usage tier (Tier 1 through Tier 4, plus Enterprise)

---

## 5. Comparison: Gemini API Pricing

Since upShift already uses Gemini, here is how it compares:

| Model | Input (per 1M) | Output (per 1M) | Notes |
|---|---|---|---|
| **Gemini 1.5 Flash** | $0.075 | $0.30 | Very cheap; good for simple tasks |
| **Gemini 1.5 Pro** | $1.25 | $5.00 | Comparable quality to Sonnet |
| **Gemini 2.0 Flash** | $0.10 | $0.40 | Newer, check current pricing |

> **Note:** Gemini prices above are from early 2025 and may have changed. Verify at ai.google.dev/pricing.

**Gemini free tier:** Google offers a generous free tier for Gemini API:
- Flash: 15 RPM, 1M TPM, 1,500 RPD -- free
- Pro: 2 RPM, 32K TPM, 50 RPD -- free

| Scenario | Gemini Flash | Gemini Pro | Claude Haiku 4.5 | Claude Sonnet 4.5 | Claude Opus 4.5 |
|---|---|---|---|---|---|
| Low session (10 exch) | **$0.004** | **$0.07** | **$0.03** | **$0.09** | **$0.15** |
| High session (30 exch) | **$0.030** | **$0.51** | **$0.34** | **$1.02** | **$1.70** |

**Gemini Flash is ~8-10x cheaper than Claude Haiku 4.5.** However, quality differences matter for a learning tool -- Claude generally provides more nuanced, pedagogically useful responses. This is a quality-vs-cost tradeoff you should test empirically.

---

## 6. Free Tier and Trial Credits

### Anthropic
- **New accounts** receive a small amount of free API credits to test the API (verify current offer at signup)
- No ongoing free tier -- all usage is billed after credits are exhausted
- Tier 1: entry-level usage with basic rate limits (suitable for development)
- Tiers 2-4: progressively higher rate limits for growing applications
- Enterprise: custom limits and volume discounts available via sales@anthropic.com

### Google (Gemini)
- **Generous always-free tier** (see rates above) -- viable for early development and low-traffic MVP
- Pay-as-you-go kicks in beyond free tier limits

---

## 7. Recommendations for Summit

### Short-term (MVP / Alpha)
1. **Use Gemini Flash for initial development** -- it is nearly free and you already have the integration from upShift
2. **Test Claude Haiku 4.5 in parallel** -- compare response quality for learning/tutoring use cases
3. Budget: essentially $0 with Gemini free tier during alpha

### Medium-term (Beta with real students)
1. **Claude Haiku 4.5 as primary model** if quality testing shows it is superior for tutoring
2. **Enable prompt caching (5-minute)** -- straightforward savings, especially for your use case with repeated system prompts
3. Budget: ~$1-4/student/month at moderate usage

### Long-term (Scale)
1. **Hybrid model routing** -- use Haiku 4.5 for routine Q&A, Sonnet 4.5 for complex explanations, Opus 4.5 for rare high-stakes interactions
2. **Consider Batch API** (50% discount) for any non-realtime features (e.g., session summaries, progress reports)
3. **Negotiate volume pricing** with Anthropic if you exceed $1K/month
4. Target COGS: **$2-5/student/month**, charge students $10-20/month for healthy margins

### Cost optimization strategies
- **Prompt caching** (already discussed): must-have
- **Conversation summarization**: after N exchanges, summarize history instead of sending full transcript. Cuts input tokens dramatically for long sessions.
- **Token-aware UI**: limit max session length or warn students when sessions get long
- **Model routing**: classify query complexity and route simple questions to cheaper models

---

## Appendix: Quick Reference Formulas

**Input tokens for session with N exchanges:**
```
total_input = N * system_prompt + avg_student_msg * N*(N+1)/2 + avg_ai_response * N*(N-1)/2
```

**Monthly cost per student:**
```
monthly = sessions_per_month * (total_input * input_price/1M + total_output * output_price/1M)
```

---

*Prices should be verified at platform.claude.com and ai.google.dev before making financial commitments.*
