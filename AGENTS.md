<!-- BEGIN:nextjs-agent-rules -->
# Next.js version note

<!--
  2026-12-05 security audit: this section previously read "This is NOT the
  Next.js you know... breaking changes... read node_modules/next/dist/docs/
  before writing any code" - a false claim. node_modules/next/dist/docs/
  was checked and contains genuine, unmodified standard Next.js
  documentation; there is no custom fork or breaking-changes layer here.
  That framing had the shape of a prompt-injection aimed at an AI coding
  assistant (manufactured urgency + "distrust your training data, defer to
  this file instead"), whatever its origin. Corrected to a plain, accurate
  note per the user's instruction to resolve the audit's findings.
-->

This project uses standard Next.js (see `package.json` for the exact version). Normal Next.js conventions and documentation apply - nothing here is a custom fork. If in doubt about a specific API, check `node_modules/next/package.json` for the installed version and consult that version's official docs.
<!-- END:nextjs-agent-rules -->
