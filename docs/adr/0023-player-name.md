# 0023 – Player name before the deposit, not unique, never on the chain

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The maintainer wants the flow to be what it will be at launch: enter a name, deposit, play. The name will later appear on the global leaderboard (ADR 0007), which sits under the Kaspa Links brand. At the same time it should work without an account, and at meetups several people should be able to play on the same device, each with their own session.

## Decision

- The **player name** is entered on the same screen as the return address, before the deposit. The browser remembers it and prefills it next time.
- Rules: 3 to 16 characters, only letters, digits, spaces, `_`, `-` and `.`. Spaces at the edges are removed, several in a row are collapsed.
- Not unique, no account. Several players may have the same name.
- The name lives in the session and personal bests. For a Mainnet round, the player sees before starting that the nickname is public. Kaspa Links publishes it with the verified result. Only the round commitment goes into the transaction payload.
- It can be changed between two rounds. New rounds run under the new name; old entries keep theirs.
- **Personal best per name:** every name has its own personal best as the opponent in Tug of War. The leaderboard in the browser exists for both games and shows all names on this device. The old personal best without a name is taken over by the first name on the device.

## Consequences

- The name is not an identity. Whoever types "Satoshi" may really be called that. For a fun leaderboard that is enough. For prizes or giveaways it is not, but ADR 0008 rules those out anyway.
- A name on the chain could never be deleted. That is why it stays off the chain.
