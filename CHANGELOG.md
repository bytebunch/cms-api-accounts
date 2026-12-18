# @bytebunch/plugin-api-accounts

## 1.2.0

### Minor Changes

- OpenAI: a key that isn't an Admin key now shows whose it is (a person's name and email, or a
  service account's name), its organization, its role there and its project, in two calls instead of
  five; before, every section said "Not allowed for this key". Its usage and limits say they need an
  Admin key.

  The service list can be searched: type any part of a name, every word typed counts, and the arrow
  keys and Enter choose. Without scripts it stays a plain list. Its code loads only on the API
  Accounts screen.

  The "Check a key" and custom service boxes no longer share an id with the form inside them.

## 1.1.0

### Minor Changes

- OpenRouter's card shows the free model requests made today as the card's other counts are:
  `1,234 of 2,000 (766 left)` in place of `1234 of 2000`, and the count alone where a key has no daily
  limit, in place of `12 of ?`.
