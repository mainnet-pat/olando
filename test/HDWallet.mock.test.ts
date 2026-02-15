import { MockNetworkProvider, randomUtxo } from "cashscript";
import { MockHDWallet, MockWallet } from "./shared";
import { HDWallet, TestNetHDWallet } from "mainnet-js";
import { olandoCategory } from "../src";
import { buildSwapTransaction } from "../src/swap";

describe('test mock a send', () => {
  it('should mock a send', async () => {
    const provider = new MockNetworkProvider();

    const otherWallet = await MockWallet(provider);

    const wallet = await MockHDWallet(provider);

    provider.addUtxo(wallet.getDepositAddress(), randomUtxo({
      satoshis: 100_000_000n, // 1 BCH
    }));
    await wallet.waitForUpdate({ timeout: 5000 });

    await wallet.send({
      cashaddr: otherWallet.getDepositAddress(),
      value: 10_000_000n, // 0.1 BCH
    });
    await wallet.waitForUpdate();

    expect(await wallet.getBalance()).toBeGreaterThan(10_000_000n - 200n);
    expect(await otherWallet.getBalance()).toBe(10_000_000n);
  });
});

describe('test mock swaps', () => {
  it('should mock a swap', async () => {
    const provider = new MockNetworkProvider();
    const wallet = await MockHDWallet(provider);

    provider.addUtxo(wallet.getDepositAddress(0), randomUtxo({
      satoshis: 3_000_000n,
    }));
    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: 3_000_000n,
    }));
    provider.addUtxo(wallet.getChangeAddress(0), randomUtxo({
      satoshis: 3_000_000n,
    }));
    await wallet.waitForUpdate({ timeout: 5000 });

    const { tradeTxList: proposedTxs } = await buildSwapTransaction(1_000_000n, wallet, olandoCategory);
    console.log(proposedTxs);

    expect(proposedTxs.length).toBeGreaterThan(0);
  });
});
