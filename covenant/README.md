# Gift lane covenant (ADR 0040)

`gift_lane_v1.sil` locks the lanes of a gift: the gift link can only make pulls back into the lane (fee and floor limited) or give everything back to the giver; after the deadline anyone can return it without a key.

## Tests with the consensus engine

They run inside a checkout of [kaspanet/silverscript](https://github.com/kaspanet/silverscript) at `3ed973335b59269293564805cc2c58a14595ec03` (v1.0.0), like Kaspa Links' covenant tests:

```bash
cp covenant/gift_lane_v1.sil covenant/gift_lane_v1_tests.rs <silverscript>/silverscript-lang/tests/
cd <silverscript> && CARGO_PROFILE_DEV_DEBUG=0 cargo test -p silverscript-lang --test gift_lane_v1_tests
```

Useful switches:

- `GIFT_REPORT_SIZES=1 … -- --nocapture`: script sizes and the compute budget each path needs
- `GIFT_PRINT_TEMPLATE=1 … -- --nocapture`: template and entry tags for `app/src/gift/giftLaneArtifact.ts`
- `GIFT_WRITE_VECTORS=<path>`: byte vectors for `app/test/giftLane.test.ts` (`gift_lane_v1_vectors.json`)
- `GIFT_SIGNED=<path>`: runs spends signed by the app (`GIFT_WRITE_SIGNED=1 npx vitest run test/giftLane.test.ts` writes `gift_lane_v1_signed.json`) through the engine, so the SDK's signature hash is checked too

After any change to the contract: regenerate the template, the vectors and the signed spends, and run both test suites.
