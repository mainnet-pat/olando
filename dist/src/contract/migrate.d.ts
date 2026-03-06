import { Contract, NetworkProvider, SignatureTemplate } from "cashscript";
import Multisig_2of3Artifact from "../../artifacts/Multisig_2of3.artifact";
import { HDWallet, TestNetHDWallet, TestNetWallet, Wallet } from "mainnet-js";
export declare const migrate: ({ provider, adminMultisigContract, councilMultisigContract, newAdminMultisigContractAddress, newIssuanceFundContractAddress, wallet, signatures, olandoCategory, send, }: {
    provider: NetworkProvider;
    adminMultisigContract: Contract<typeof Multisig_2of3Artifact>;
    councilMultisigContract: Contract<typeof Multisig_2of3Artifact>;
    newAdminMultisigContractAddress: string;
    newIssuanceFundContractAddress: string;
    wallet: Wallet | TestNetWallet | HDWallet | TestNetHDWallet;
    signatures: [Uint8Array | SignatureTemplate, Uint8Array | SignatureTemplate];
    olandoCategory: string;
    send?: boolean;
}) => Promise<string>;
