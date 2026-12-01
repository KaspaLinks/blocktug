import { ADDRESS_PREFIX, IS_MAINNET, NETWORK_LABEL } from '../config';
import { kaspa } from '../kaspa/sdk';

export type AddressCheck = { ok: true; address: string } | { ok: false; reason: string };

/**
 * ADR 0004: the return address is checked for format and network
 * before the game even shows the session wallet's address.
 */
export function checkReturnAddress(input: string, sessionAddress?: string): AddressCheck {
  const address = input.trim().toLowerCase();
  if (!address) return { ok: false, reason: 'Please enter your return address.' };
  const otherPrefix = IS_MAINNET ? 'kaspatest:' : 'kaspa:';
  if (address.startsWith(otherPrefix)) {
    return {
      ok: false,
      reason: IS_MAINNET
        ? 'That is a testnet address. KasGames runs on mainnet here.'
        : `That is a mainnet address. KasGames runs on ${NETWORK_LABEL} here, please enter a ${ADDRESS_PREFIX}: address.`,
    };
  }
  if (!address.startsWith(`${ADDRESS_PREFIX}:`)) {
    return { ok: false, reason: `The address must start with ${ADDRESS_PREFIX}:` };
  }
  let valid = false;
  try {
    valid = kaspa.Address.validate(address);
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'This address is not valid. Please check it again.' };
  if (sessionAddress && address === sessionAddress) {
    return { ok: false, reason: 'That is the session wallet address. Please enter your own wallet address.' };
  }
  return { ok: true, address };
}
