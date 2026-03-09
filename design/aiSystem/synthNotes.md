# AI System Design & Automation Principles (Adapted for Robotics)

These notes are synthesized from a lecture on scaling up AI development workflows. Since you’re building code to control a robot (which involves hardware, real-world physics, and safety constraints), some of these principles are even *more* critical for you than a standard web developer.

## Core Philosophy: Stop Being the Bottleneck

The biggest trap when using AI to write code is becoming the manual reviewer for every single line it generates (Stage 2). 

**The Goal:** Move to a stage where the AI understands your codebase, rules, and hardware constraints well enough that *verification is automated* (Stage 3), eventually leading to autonomous pipelines (Stage 4).
*   **Improve the System, Not Just the Code:** When the AI messes up, your instinct is to go in and fix the code yourself. **Stop.** Instead, improve the system. If the AI missed a safety constraint on a motor, add a rule to the system so it never misses it again. Avoid the trap of getting manually involved.
*   **50/50 Rule:** Spend at least half of your time improving the AI system itself (giving it better prompts, tests, and context) rather than acting as a junior developer.

## 1. Spec-Driven Development is King

Because AI can write software incredibly fast, you need to spend *way* more time planning, architecting, and writing specifications. 
*   **The Workflow:** 
    1. Think in high-level architecture plans.
    2. Make specific decisions about hardware interfaces, protocols, and safety limits.
    3. Write files that act as your "personal pseudo-code" (a highly detailed, logical spec).
    4. Hand that spec/pseudo-code to the AI to execute the actual implementation. *(Note: This dramatically reduces hallucination and errors.)*
*   **Multi-Model Strategy:** Use Claude to write the implementation plan, and have OpenAI (ChatGPT) review the plan to find holes or logic errors before any code is written.

## 2. Automating What Should Be Automated

Let the AI code the things that can be coded, so you can focus on the things the AI *cannot* do (like physical robot tuning, hardware debugging, and real-world testing).

*   **Custom Context & Skills:** Use system files (like a `claude.md` or `.cursorrules`) to feed the AI your specific robotics patterns. Create specific "skills" (mini-prompts) that just load the context needed for a specific task (e.g., "Load PID tuning context").
*   **Hooks & Verification Gates:** Set up automated hooks triggered by events. For a robot, this is massive. You can inject code patterns to force the AI to run all simulations or safety checks before a push. 
*   **Tests as the Differentiator:** Because you are on hardware, tests are your safety net. Build automated verification gates. Have the AI generate tests to ensure its own code does what you want. Iterate until it passes acceptance criteria without human intervention.
*   **Vulnerability Checking:** Have the AI explicitly check the code it writes for security vulnerabilities or edge-case physical failures (e.g., "What happens if this sensor unplugs?").

## 3. High-Leverage Learning

*   Know what is worth learning and what isn't. You don't need to memorize boilerplate C++ or ROS2 syntax anymore. 
*   Instead, have the AI teach you the fundamental principles that matter (e.g., control theory, filtering, real-time operating system concepts). You can even build an AI "skill" whose sole job is to teach you the best way to learn a new hardware protocol.

## Summary for Robotics

Because a robot can break physical things, "Earning Autonomy" is critical. Don't skip from manual coding straight to autonomous AI agents. Go up one level at a time:
1.  **Draft a rock-solid spec** for a subsystem.
2.  **Use AI to build it**, leveraging specific context files.
3.  **Use AI to write the tests/simulations** that verify it.
4.  **Add a verification gate** so the AI knows if it succeeded or failed before you even test it on the physical hardware.
