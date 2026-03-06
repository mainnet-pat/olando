import { Contract, NetworkProvider, SignatureTemplate } from "cashscript";
import Multisig_2of3Artifact from "../../artifacts/Multisig_2of3.artifact";
import { HDWallet, TestNetHDWallet, TestNetWallet, Wallet } from "mainnet-js";
export declare const dissolveIssuanceFund: ({ wallet, provider, olandoCategory, councilMultisigContract, adminMultisigContract, signatures, send, }: {
    wallet: Wallet | TestNetWallet | HDWallet | TestNetHDWallet;
    provider: NetworkProvider;
    olandoCategory: string;
    councilMultisigContract: Contract<typeof Multisig_2of3Artifact>;
    adminMultisigContract: Contract<typeof Multisig_2of3Artifact>;
    signatures: [Uint8Array | SignatureTemplate, Uint8Array | SignatureTemplate];
    send?: boolean;
}) => Promise<string>;
