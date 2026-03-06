import { Contract, NetworkProvider, SignatureTemplate, TransactionBuilder } from "cashscript";
import IssuanceFundArtifact from "../../artifacts/IssuanceFund.artifact";
import Multisig_2of3Artifact from "../../artifacts/Multisig_2of3.artifact";
import { addressToLockScript, findAuthGuard, toTokenAddress } from "../utils";
import { HDWallet, TestNetHDWallet, TestNetWallet, Wallet } from "mainnet-js";

// Dissolves the IssuanceFund contract back into the auth guard, transferring all tokens to the auth guard and BCH to the user
// It is initiated by the user holding the auth key
// It produces a partially signed multisig transaction that needs to be signed by other multisig members with `addMultisigSignature`
export const dissolveIssuanceFund = async ({
  wallet,
  provider,
  olandoCategory,
  councilMultisigContract,
  adminMultisigContract,
  signatures,
  send = true,
}: {
  wallet: Wallet | TestNetWallet | HDWallet | TestNetHDWallet,
  provider: NetworkProvider,
  olandoCategory: string,
  councilMultisigContract: Contract<typeof Multisig_2of3Artifact>,
  adminMultisigContract: Contract<typeof Multisig_2of3Artifact>,
  signatures: [Uint8Array | SignatureTemplate, Uint8Array | SignatureTemplate],
  send?: boolean,
}) => {
  console.log("getting userUtxos");
  const userUtxos = await wallet.getUtxos();
  const issuanceFundContract = new Contract(
    IssuanceFundArtifact,
    [addressToLockScript(councilMultisigContract.address), addressToLockScript(adminMultisigContract.address)],
    { provider, addressType: 'p2sh20' }
  );

  const authGuard = await findAuthGuard({
    predeployment: false,
    provider,
    // authKeyHolderAddress: address,
    wallet,
    olandoCategory: olandoCategory,
  });

  if (!authGuard) {
    throw new Error('No valid auth guard pair found in the wallet');
  }

  console.log("getting contractUtxos for contract", issuanceFundContract.address);
  const contractUtxo = (await provider.getUtxos(issuanceFundContract.address)).find(u =>
    u.token?.category === olandoCategory &&
    u.token?.nft?.capability === 'mutable' &&
    u.token.nft.commitment.length === 16
  )!;

  console.log("getting adminUtxo for address", adminMultisigContract.address)
  const adminUtxo = (await provider.getUtxos(adminMultisigContract.address)).find(u =>
    u.satoshis === 1000n,
  )!;

  // funding utxo
  console.log("getting fundingUtxo");
  const fundingUtxo = userUtxos.find(u =>
    u.token === undefined &&
    u.satoshis >= 10_000n
  );
  if (!fundingUtxo) {
    throw new Error(`No funding UTXO found in wallet`);
  }

  const authKeyPriv = wallet.walletCache.get(authGuard.authKeyUtxo.address)?.privateKey;
  if (!authKeyPriv) {
    throw new Error(`Private key for auth key UTXO not found in wallet cache`);
  }

  const fundingPriv = wallet.walletCache.get(fundingUtxo.address)?.privateKey;
  if (!fundingPriv) {
    throw new Error(`Private key for funding UTXO not found in wallet cache`);
  }

  console.log("building dissolve tx");
  const builder = new TransactionBuilder({ provider })
    .addInput(authGuard.authGuardUtxo, authGuard.authGuardContract.unlock.unlockWithNft(true))
    .addInput(authGuard.authKeyUtxo, new SignatureTemplate(authKeyPriv).unlockP2PKH())
    .addInput(adminUtxo, adminMultisigContract.unlock.spend(...(signatures as [Uint8Array | SignatureTemplate, Uint8Array | SignatureTemplate]), 0n))
    .addInput(contractUtxo, issuanceFundContract.unlock.dissolveIntoAuthguard())
    .addInput(fundingUtxo, new SignatureTemplate(fundingPriv).unlockP2PKH())
    .addOutput({
      to: authGuard.authGuardContract.tokenAddress,
      amount: authGuard.authGuardUtxo.satoshis,
      token: {
        ...authGuard.authGuardUtxo.token!,
        amount: authGuard.authGuardUtxo.token!.amount + contractUtxo.token!.amount,
        nft: {
          ...authGuard.authGuardUtxo.token!.nft,
          capability: 'mutable',
          commitment: '',
        }
      },
    })
    .addOutput({
      to: toTokenAddress(wallet.getDepositAddress()),
      amount: authGuard.authKeyUtxo.satoshis,
      token: {
        ...authGuard.authKeyUtxo.token!,
      },
    });

  const txSize = builder.build().length / 2;
  const change = builder.inputs.reduce((sum, input) => sum + input.satoshis, 0n) -
    builder.outputs.reduce((sum, output) => sum + (output.amount ?? 0n), 0n);
  builder.addOutput({
    to: wallet.getChangeAddress(),
    amount: change - BigInt(txSize) - 100n, // BCH change
    token: undefined,
  });

  // {
  //   const txSize = builder.build().length / 2;
  //   const change = builder.inputs.reduce((sum, input) => sum + input.satoshis, 0n) -
  //     builder.outputs.reduce((sum, output) => sum + (output.amount ?? 0n), 0n);
  //   console.log(`Transaction size: ${txSize} bytes, change: ${change} satoshis, fee/byte ${Number(change) / txSize}`);
  // }

  if (send) {
    const result = await builder.send();
    return result.hex;
  }

  return builder.build();
};
