# Contributing to CanopyLens

Thanks for helping. CanopyLens identifies wildlife from sounds and photos, and aims to say "I don't know" instead of guessing.

## Ways to help

- Report bugs
- Improve the models, the website or the documentation
- Suggest species or openly licensed data sources

## Reporting a bug

Search the existing issues first. If yours is new, include:

- What you did, step by step
- What you expected and what happened
- Your browser or operating system
- A screenshot or error message, with keys and private data removed

## Making a change

1. Fork the repository and clone your fork.
2. Create a branch: `git checkout -b fix/short-description`
3. Make one focused change.
4. Test it, and say in the pull request how you tested it.
5. Commit with a clear message, such as `Fix result shown when no file is uploaded`.
6. Push your branch and open a pull request. Link the related issue.

## Project rules

- **No invented results.** Never show a label, score or metric that did not come from a real run. Label sample or cached output clearly.
- **Unknown means unknown.** "Possibly new" is a lead for expert review, not a discovery.
- **Keep the test data clean.** Do not train on test recordings, test photos or held-out species. Keep synthetic data out of the test set.
- **Report model changes honestly.** Give before and after metrics on the same test set.

## Data and licences

- Add only data you are allowed to use.
- Record the source, author and licence for every file or dataset.
- Do not publish exact locations of sensitive or threatened species.
- Do not commit large raw datasets.

## Keys and secrets

Keep API keys in `.env`, which must be listed in `.gitignore`. Never put a key in code, issues or screenshots. If a key is exposed, revoke it and create a new one.

## Conduct

Be respectful and patient. Critique the work, not the person.
