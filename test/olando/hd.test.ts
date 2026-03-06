import { MockNetworkProvider, randomUtxo } from 'cashscript';
import 'cashscript/jest';
import { deployContractFromAuthGuard, donate, investInIssuanceFund, olandoCategory } from '../../src/index.js';
import { getAdminMultisig2of3Contract, getCouncilMultisig2of3Contract, MockHDWallet, setupAuthGuard } from '../shared.js';

describe('test contract functions', () => {
  it('test issuance function', async () => {
    const provider = new MockNetworkProvider();
    const wallet = await MockHDWallet(provider);
    provider.reset();

    // Large UTXO for deploy funding (consumed by deployContractFromAuthGuard)
    provider.addUtxo(wallet.getDepositAddress(0), randomUtxo({
      satoshis: BigInt(0.12 * 1e8),
    }));

    // Two UTXOs at the same address for invest: the contract requires
    // investmentUtxo and councilFundUtxo to share the same address
    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: BigInt(0.01 * 1e8),
    }));
    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: 1000n,
    }));
    await wallet.waitForUpdate();

    const councilMultisigContract = getCouncilMultisig2of3Contract(provider);
    const adminMultisigContract = getAdminMultisig2of3Contract(provider);

    await setupAuthGuard(provider, wallet.getDepositAddress(0));
    await wallet.waitForUpdate();
    await deployContractFromAuthGuard({
      provider,
      wallet,
      councilContract: councilMultisigContract,
      adminContract: adminMultisigContract,
      olandoCategory: olandoCategory,
      deploymentMtp: BigInt(Math.floor(Date.now() / 1000) - 40 * 60 * 60),
    });

    const olandoBalanceBefore = await  wallet.getTokenBalance(olandoCategory);
    expect(olandoBalanceBefore).toBe(0n);
    await investInIssuanceFund({
      investAmountBch: 0.001,
      provider,
      wallet,
      councilMultisigContract,
      adminMultisigContract,
      olandoCategory,
    });
    expect(await wallet.getTokenBalance(olandoCategory)).toBeGreaterThan(olandoBalanceBefore);
  });

  it('test donation to contract, no token change', async () => {
    const provider = new MockNetworkProvider();
    const wallet = await MockHDWallet(provider);
    provider.reset();

    provider.addUtxo(wallet.getDepositAddress(0), randomUtxo({
      satoshis: BigInt(0.12 * 1e8),
    }));

    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: BigInt(0.01 * 1e8),
    }));
    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: 1000n,
    }));
    await wallet.waitForUpdate();

    const councilMultisigContract = getCouncilMultisig2of3Contract(provider);
    const adminMultisigContract = getAdminMultisig2of3Contract(provider);

    await setupAuthGuard(provider, wallet.getDepositAddress(0));
    await wallet.waitForUpdate();
    await deployContractFromAuthGuard({
      provider,
      wallet,
      councilContract: councilMultisigContract,
      adminContract: adminMultisigContract,
      olandoCategory: olandoCategory,
      deploymentMtp: BigInt(Math.floor(Date.now() / 1000) - 40 * 60 * 60),
    });

    // reduce the amount of tokens in the contract to test donation
    await investInIssuanceFund({
      investAmountBch: 0.001,
      provider,
      wallet,
      councilMultisigContract,
      adminMultisigContract,
      olandoCategory,
    });

    const donationUtxo = randomUtxo({
      satoshis: 1000n,
      token: {
        amount: 1_00n, // 2 decimals
        category: olandoCategory,
      }
    });
    provider.addUtxo(wallet.getDepositAddress(1), donationUtxo);
    await wallet.waitForUpdate();

    await donate({
      wallet,
      provider,
      olandoCategory,
      councilMultisigContract,
      adminMultisigContract,
      donationTokenAmount: donationUtxo.token!.amount,
    });
  });

  it('test donation to contract, with token change', async () => {
    const provider = new MockNetworkProvider();
    const wallet = await MockHDWallet(provider);
    provider.reset();

    provider.addUtxo(wallet.getDepositAddress(0), randomUtxo({
      satoshis: BigInt(0.12 * 1e8),
    }));

    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: BigInt(0.01 * 1e8),
    }));
    provider.addUtxo(wallet.getDepositAddress(1), randomUtxo({
      satoshis: 1000n,
    }));
    await wallet.waitForUpdate();

    const councilMultisigContract = getCouncilMultisig2of3Contract(provider);
    const adminMultisigContract = getAdminMultisig2of3Contract(provider);

    await setupAuthGuard(provider, wallet.getDepositAddress(0));
    await wallet.waitForUpdate();
    await deployContractFromAuthGuard({
      provider,
      wallet,
      councilContract: councilMultisigContract,
      adminContract: adminMultisigContract,
      olandoCategory: olandoCategory,
      deploymentMtp: BigInt(Math.floor(Date.now() / 1000) - 40 * 60 * 60),
    });

    // reduce the amount of tokens in the contract to test donation
    await investInIssuanceFund({
      investAmountBch: 0.001,
      provider,
      wallet,
      councilMultisigContract,
      adminMultisigContract,
      olandoCategory,
    });

    const donationUtxo = randomUtxo({
      satoshis: 1000n,
      token: {
        amount: 1_00n, // 2 decimals
        category: olandoCategory,
      }
    });
    provider.addUtxo(wallet.getDepositAddress(), donationUtxo);
    await wallet.waitForUpdate();

    await donate({
      wallet,
      provider,
      olandoCategory,
      councilMultisigContract,
      adminMultisigContract,
      donationTokenAmount: donationUtxo.token!.amount - 10n,
    });
  });
});
