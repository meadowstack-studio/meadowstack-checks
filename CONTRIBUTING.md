# Contributing

The most useful report is a rule that was missed or a finding that was wrong.
Open an issue with the shortest piece of code or HTML that shows it, and what you expected.

To change something:

```bash
npm install
npx playwright install chromium
npm test
```

- A new pattern for the rule check comes with a case in `rule-check/test/find-rules.test.mjs`. Add one that must be found and one that must not.
- A new rule for the screen check comes with two pages, one that breaks it and one that does not. They are in `screen-check/test/screen-check.test.mjs`.
- The code is JavaScript with no build step, so what you read is what runs.

Found a security problem? Write to hello@meadowstack.com instead of opening an issue.
