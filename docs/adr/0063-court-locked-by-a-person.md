# 0063 The court can be locked by a person

The model finds the court in every picture. It fails on views it has not learned: wooden floors, lines of
several sports, odd corners. Most cameras do not move, so a court that is right once stays right.

- `Match.courtLines` holds `mode` (`auto` or `locked`) and `locks`. A lock is a mapping from court metres
  to shares of the picture, for the whole match or from a moment of one recording on (a camera that was
  moved). Going back to `auto` keeps the locks.
- An analysis request carries the lock that holds for its clip as `court`. The engine then takes it for
  every frame and does not ask the model. A new analysis reads the lock again.
- A person starts from what the model sees at the moment on screen. That question is a `RALLY_SCAN` job
  with the recipe `court-find/single-view-v1`: the same stored media and model, answered in 2-3 s, before
  all other work. It has no scan chunk; the server reads its answer when the page asks.
- Rallies that were analysed with another court are counted by comparing the court in their request with
  the one that holds now. They are analysed again only when somebody asks for it. Hits, kinds of hits and
  names that were given by hand are taken over.
- Four points place the court. Which corner is which and which way the court lies follow from the picture
  and are never asked, so points cannot be mixed up.
