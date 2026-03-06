import { NetworkProvider, Contract } from "cashscript";
import Multisig_2of3Artifact from "../../artifacts/Multisig_2of3.artifact";
import { HDWallet, TestNetHDWallet, TestNetWallet, Wallet } from "mainnet-js";
export declare const donate: ({ wallet, provider, olandoCategory, councilMultisigContract, adminMultisigContract, donationTokenAmount, }: {
    wallet: Wallet | TestNetWallet | HDWallet | TestNetHDWallet;
    provider: NetworkProvider;
    olandoCategory: string;
    councilMultisigContract: Contract<typeof Multisig_2of3Artifact>;
    adminMultisigContract: Contract<typeof Multisig_2of3Artifact>;
    donationTokenAmount: bigint;
}) => Promise<void>;
