# NZ hacked

A timeline of reported cyber incidents affecting New Zealand services. It's a static site with no build step.

## Run it

    python3 -m http.server 8000

Then open http://localhost:8000.

## Add an incident

1. Add a line to `events.csv` for each service that was hit: `date,service,id`. If one hack hit several services, give each its own line with the same ID. Dates are `YYYY-MM-DD`, from 2026-11-01 on (to go earlier, change `START` in `timeline.js`). Use the date it became public, or the date it was found if that is unclear. IDs use lowercase letters, numbers and hyphens.
2. Create one `events/<id>/info.json` for the hack:

```json
{
  "title": "Example Ltd says customer details were accessed",
  "organisation": "Example Ltd",
  "summary": "What happened, in a sentence or two.",
  "ai_role": "not established",
  "checked": false,
  "screenshot": "screenshot.png",
  "screenshot_alt": "What the screenshot shows",
  "sources": [{ "title": "Publisher, date", "url": "https://example.com/" }]
}
```

3. If you have a screenshot, put it in the same folder. If not, leave out both screenshot lines.

For `ai_role`, say who made the claim, such as "The company says attackers used AI tools". Use "not established" if nobody has. Set `checked` to `true` once the entry matches a statement from the organisation or a regulator. Leave personal details and leaked data out of text and screenshots.

## Publish it

Push to GitHub, then go to Settings > Pages and deploy from the `main` branch, root folder.

## Licences

- Code (HTML, CSS and JavaScript): copyright 2026 Brenda Wallace and contributors, [AGPL-3.0-or-later](LICENSE). If you run a changed version as a public site, you need to share your changes.
- Incident data (`events.csv` and the `info.json` files): [CC BY 4.0](LICENSE-DATA). Credit "NZ hacked contributors".
- Screenshots aren't covered by either licence. Copyright stays with whoever owns what they show.

By sending a pull request, you agree to share your work under these licences.

Built with help from AI (Claude Code, claude-opus-5-6).
