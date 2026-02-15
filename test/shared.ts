import { encodeCashAddress, encodePrivateKeyWif, hash160, hexToBin, secp256k1 } from "@bitauth/libauth";
import { Contract, MockNetworkProvider, randomNFT, randomUtxo, SignatureTemplate, Utxo as CsUtxo } from "cashscript";
import { binToHex, sha256, TestNetHDWallet, TestNetWallet, TokenI, utf8ToBin, Utxo, } from "mainnet-js";
import AuthGuardArtifact from "../artifacts/AuthGuard.artifact.js";
import Multisig_2of3Artifact from "../artifacts/Multisig_2of3.artifact.js";
import { AuthGuardInitialSupply, getCauldronPoolContractInstance, olandoCategory, replaceArtifactPlaceholders } from "../src";

export const aliceHDXpriv = "tprv8fUEjWYNqhPXCBSccqfHZ7EJgqpA4rZ5v6kMchMRZfMbacsVUqv2xzvEBRveB1251NXBJKM1oJcSYjM3SufctUovZWp4VwVadGvsAGM6po7";

export const alicePriv = hexToBin('1'.repeat(64));
export const aliceSigTemplate = new SignatureTemplate(alicePriv);
export const alicePub = secp256k1.derivePublicKeyCompressed(alicePriv) as Uint8Array;
export const alicePkh = hash160(alicePub);
export const aliceAddress = encodeCashAddress({ prefix: 'bchtest', type: 'p2pkh', payload: alicePkh, throwErrors: true }).address;

export const bobPriv = hexToBin('2'.repeat(64));
export const bobSigTemplate = new SignatureTemplate(bobPriv);
export const bobPub = secp256k1.derivePublicKeyCompressed(bobPriv) as Uint8Array;
export const bobPkh = hash160(bobPub);
export const bobAddress = encodeCashAddress({ prefix: 'bchtest', type: 'p2pkh', payload: bobPkh, throwErrors: true }).address;

export const charliePriv = hexToBin('3'.repeat(64));
export const charlieSigTemplate = new SignatureTemplate(charliePriv);
export const charliePub = secp256k1.derivePublicKeyCompressed(charliePriv) as Uint8Array;
export const charliePkh = hash160(charliePub);
export const charlieAddress = encodeCashAddress({ prefix: 'bchtest', type: 'p2pkh', payload: charliePkh, throwErrors: true }).address;

export const davePriv = hexToBin('4'.repeat(64));
export const daveSigTemplate = new SignatureTemplate(davePriv);
export const davePub = secp256k1.derivePublicKeyCompressed(davePriv) as Uint8Array;
export const davePkh = hash160(davePub);
export const daveAddress = encodeCashAddress({ prefix: 'bchtest', type: 'p2pkh', payload: davePkh, throwErrors: true }).address;

type WalletProvider = {
  getUtxos: (cashaddr: string) => Promise<Utxo[]>;
  subscribeToAddress: (cashaddr: string, callback: (args: [address: string, status: string | null]) => void) => Promise<() => void>;
  getBalance: (cashaddr: string) => Promise<bigint>;
  getHistory: (address: string, fromHeight?: number, toHeight?: number) => Promise<any[]>;
};

async function patchProvider(provider: MockNetworkProvider, walletProvider: WalletProvider) {
  walletProvider.getUtxos = async (cashaddr: string): Promise<Utxo[]> => {
    const utxos = await provider.getUtxos(cashaddr);
    return utxos.map(utxo => ({
      ...utxo,
      address: cashaddr,
    })) as Utxo[];
  };

  walletProvider.subscribeToAddress = async (cashaddr: string, callback: (args: [address: string, status: string | null]) => void) => {    
    let prevStatus: string | null = null;
    const interval = setInterval(async () => {
      const utxos = await provider.getUtxos(cashaddr);
      if (!utxos.length) {
        callback([cashaddr, null]);
      } else {
        const status = binToHex(sha256.hash(utf8ToBin(utxos.reduce((prev, curr) => {
          return prev + curr.txid + curr.vout;
        }, ""))));
        if (status !== prevStatus) {
          callback([cashaddr, status]);
        }
        prevStatus = status;
      }
    }, 250);

    return async () => {
      clearInterval(interval);
    };
  };

  walletProvider.getBalance = async (cashaddr: string): Promise<bigint> => {
    const utxos = await provider.getUtxos(cashaddr);
    return utxos.reduce((sum, utxo) => sum + utxo.satoshis, 0n);
  };

  walletProvider.getHistory = async (_address: string, _fromHeight: number = 0, _toHeight: number = -1) => {
    return [];
  };
}

export const MockWallet = async (provider: MockNetworkProvider, privKey?: Uint8Array): Promise<TestNetWallet> => {
  const wallet = await TestNetWallet.fromPrivateKey(privKey ?? alicePriv);

  await patchProvider(provider, wallet.provider);

  wallet.submitTransaction = async (transaction: Uint8Array, _awaitPropagation?: boolean): Promise<string> => {
    const txid = await provider.sendRawTransaction(binToHex(transaction));
    return txid;
  };

  return wallet;
};

export const MockHDWallet = async (provider: MockNetworkProvider, xpriv?: string): Promise<TestNetHDWallet> => {
  const wallet = new TestNetHDWallet();

  await patchProvider(provider, wallet.provider);

  wallet.submitTransaction = async (transaction: Uint8Array, _awaitPropagation?: boolean): Promise<string> => {
    const txid = await provider.sendRawTransaction(binToHex(transaction));
    return txid;
  };

  // @ts-ignore
  wallet.xPriv = xpriv ?? aliceHDXpriv;
  // @ts-ignore
  await wallet.initialize();

  return wallet;
};

export const setupAuthGuard = async (provider: MockNetworkProvider, address?: string) => {
  const authKeyUtxo = randomUtxo({
    satoshis: 1000n,
    token: randomNFT({
      nft: {
        capability: 'none',
        commitment: '00',
      }
    })
  });
  provider.addUtxo(address ?? aliceAddress, authKeyUtxo);

  const authGuardContract = new Contract(AuthGuardArtifact, [binToHex(hexToBin(authKeyUtxo.token!.category).reverse())], { provider, addressType: "p2sh20" });

  provider.addUtxo(authGuardContract.address, randomUtxo({
    satoshis: 1000n,
    token: {
      amount: AuthGuardInitialSupply, // 2 decimals
      category: olandoCategory,
      nft: {
        capability: 'mutable',
        commitment: '',
      }
    }
  }));
}

export const setupFakeCauldronPools = async (provider: MockNetworkProvider) => {
  const fakeCauldron = getCauldronPoolContractInstance(provider, alicePkh);
  provider.addUtxo(fakeCauldron.address, randomUtxo({
    satoshis: 100000n,
    token: {
      amount: 3000n, // cauldron pool token output
      category: olandoCategory,
    }
  }));

  provider.addUtxo(fakeCauldron.address, randomUtxo({
    satoshis: 200000n,
    token: {
      amount: 4000n, // cauldron pool token output
      category: olandoCategory,
    }
  }));

  return { fakeCauldron }
}

export const getAdminMultisig2of3Contract = (provider: MockNetworkProvider) => {
  const artifact = replaceArtifactPlaceholders(Multisig_2of3Artifact, {
    pubkeyA: alicePub,
    pubkeyB: bobPub,
    pubkeyC: charliePub,
  });

  const contract = new Contract(artifact, [], { provider, ignoreFunctionSelector: true, addressType: 'p2sh20' });
  return contract;
}

export const getCouncilMultisig2of3Contract = (provider: MockNetworkProvider) => {
  const artifact = replaceArtifactPlaceholders(Multisig_2of3Artifact, {
    pubkeyA: alicePub,
    pubkeyB: bobPub,
    pubkeyC: davePub,
  });

  const contract = new Contract(artifact, [], { provider, ignoreFunctionSelector: true, addressType: 'p2sh20' });
  return contract;
}