import { SignatureTemplate, TransactionBuilder } from "cashscript";
import { libauthOutputToCashScriptOutput, zip } from "cashscript/dist/utils";
import { SendRequest } from "mainnet-js";
import { binToHex, hexToBin, privateKeyToP2pkhLockingBytecode } from "@bitauth/libauth";
import { buildSwapTransaction } from "../swap";
import { vmToBigInt, getCauldronPoolContractInstance, toTokenAddress, padVmNumber, addressToLockScript, require, MaxTokenSupply } from "../utils";
import { Contract } from "cashscript";
import IssuanceFundArtifact from "../../artifacts/IssuanceFund.artifact";
export const investInIssuanceFund = async ({ investAmountBch, provider, wallet, councilMultisigContract, adminMultisigContract, olandoCategory, send = true, }) => {
    let userUtxos = await wallet.getUtxos();
    const issuanceFundContract = new Contract(IssuanceFundArtifact, [
        addressToLockScript(councilMultisigContract.address),
        addressToLockScript(adminMultisigContract.address),
    ], { provider, addressType: 'p2sh20' });
    console.log("getting contractUtxos for contract", issuanceFundContract.address);
    const contractUtxo = (await provider.getUtxos(issuanceFundContract.address)).find(u => u.token?.category === olandoCategory &&
        u.token?.nft?.capability === 'mutable' &&
        u.token.nft.commitment.length === 16);
    if (!contractUtxo) {
        throw new Error(`No valid contract UTXO found for issuance contract ${issuanceFundContract.address}`);
    }
    const deploymentTime = vmToBigInt(contractUtxo.token.nft.commitment.slice(0, 8));
    const lastInteractionTime = vmToBigInt(contractUtxo.token.nft.commitment.slice(8, 16));
    let userBchUtxos = userUtxos.filter(u => u.token === undefined);
    if (userBchUtxos.length === 0) {
        throw new Error(`No BCH UTXOs found in wallet`);
    }
    // The contract requires tx.inputs[1].lockingBytecode == investor's token output,
    // so investmentUtxo and councilFundUtxo must share the same address.
    const depositAddress = wallet.getDepositAddress();
    if (userBchUtxos.length === 1) {
        await wallet.send(new SendRequest({
            cashaddr: depositAddress,
            value: 1000n,
        }), {
            queryBalance: false,
        });
        await wallet.waitForUpdate();
        userUtxos = await wallet.getUtxos();
        userBchUtxos = userUtxos.filter(u => u.token === undefined);
    }
    const investAmountSat = BigInt(Math.round(investAmountBch * 1e8).toFixed(0));
    const balance = userBchUtxos.reduce((sum, u) => sum + u.satoshis, 0n);
    if (balance < investAmountSat + 5000n) {
        throw new Error(`Not enough BCH balance to invest ${investAmountBch} BCH, current balance: ${Number(balance) / 1e8} BCH`);
    }
    // Find a pair of BCH UTXOs at the same address: one large enough for the investment
    // (funding + cauldron token-buy), and one for the council output balance (>= 1000 sats).
    let investmentUtxo;
    let councilFundUtxo;
    for (const u of userBchUtxos) {
        if (u.satoshis < investAmountSat + 5000n)
            continue;
        const partner = userBchUtxos.find(v => v.satoshis >= 1000n &&
            v.address === u.address &&
            !(v.txid === u.txid && v.vout === u.vout));
        if (partner) {
            investmentUtxo = u;
            councilFundUtxo = partner;
            break;
        }
    }
    if (!investmentUtxo || !councilFundUtxo) {
        // No same-address pair found — consolidate both to depositAddress
        await wallet.send([new SendRequest({
                cashaddr: depositAddress,
                value: investAmountSat + 5000n,
            }), new SendRequest({
                cashaddr: depositAddress,
                value: 1000n,
            })], {
            queryBalance: false,
        });
        await wallet.waitForUpdate();
        userUtxos = await wallet.getUtxos();
        userBchUtxos = userUtxos.filter(u => u.token === undefined);
        for (const u of userBchUtxos) {
            if (u.satoshis < investAmountSat + 5000n)
                continue;
            const partner = userBchUtxos.find(v => v.satoshis >= 1000n &&
                v.address === u.address &&
                !(v.txid === u.txid && v.vout === u.vout));
            if (partner) {
                investmentUtxo = u;
                councilFundUtxo = partner;
                break;
            }
        }
    }
    if (!investmentUtxo) {
        throw new Error(`No funding UTXO found in wallet`);
    }
    if (!councilFundUtxo) {
        throw new Error(`No council UTXO found at the same address as any funding UTXO`);
    }
    console.log("building cauldron swap tx base");
    const utxos = userUtxos.filter(u => !(u.txid === councilFundUtxo.txid && u.vout === councilFundUtxo.vout));
    const { tradeTxList: proposedTxs, pools } = (await buildSwapTransaction(investAmountSat, wallet, olandoCategory, utxos));
    const proposedTx = proposedTxs[0];
    console.log("building invest tx");
    const cauldronPoolUtxos = zip(proposedTx.libauth_generated_transaction.inputs, proposedTx.libauth_source_outputs).map(([input, sourceOutput]) => ({
        txid: binToHex(input.outpointTransactionHash),
        vout: input.outpointIndex,
        satoshis: sourceOutput.valueSatoshis,
        token: sourceOutput.token ? {
            category: binToHex(sourceOutput.token.category),
            amount: sourceOutput.token.amount,
            nft: sourceOutput.token.nft ? {
                capability: sourceOutput.token.nft.capability,
                commitment: binToHex(sourceOutput.token.nft.commitment),
            } : undefined,
        } : undefined,
    }));
    const cauldronPoolOutputs = proposedTx.libauth_generated_transaction.outputs.map((output) => libauthOutputToCashScriptOutput(output));
    const cauldronTradeAdjustedTokenAmount = 95n * cauldronPoolOutputs.at(-2).token.amount / 100n; // 95% of the cauldron pool token-buy output
    const currentTime = BigInt(Math.floor(Date.now() / 1000) - 2 * 60 * 60); // Current time in seconds since epoch - 2h
    const intialSupply = MaxTokenSupply; // with 2 decimals
    const issued = intialSupply - contractUtxo.token.amount;
    const SCALE = 1000000000n; // 1e9 for scaling
    const t = currentTime - deploymentTime; // time in seconds since startTime
    const k = 3n; // 3E-9 scaled by 1e9
    const denom = SCALE + k * t; // (1 + 3E-9 * t) * 1e9
    const denomSquared = denom * denom / SCALE; // (1 + 3E-9 * t)^2 * 1e9
    const currentEmissionCap = intialSupply * (SCALE - SCALE * SCALE / denomSquared) / SCALE;
    console.log("deploymentTime", deploymentTime);
    console.log("currentTime", currentTime);
    console.log("t", t);
    console.log("currentEmissionCap", currentEmissionCap);
    console.log("issued", issued);
    console.log("currentEmissionCap - issued", currentEmissionCap - issued);
    // use inputs.length to find the cauldron token-buy output, since last ouput could be a bch change
    const tokensBought = 100n * cauldronTradeAdjustedTokenAmount / 95n;
    const issue = tokensBought * 9n / 10n + 1n; // 90% of tokens bought
    require(issue <= currentEmissionCap - issued, "Issue amount exceeds current emission cap");
    // The contract requires tx.inputs[1].lockingBytecode == investor's token output lockingBytecode,
    // so the council-balancing UTXO at input[1] must be at the same address as the investment UTXO.
    const investPrivKey = wallet.walletCache?.get(councilFundUtxo.address)?.privateKey;
    if (!investPrivKey) {
        throw new Error(`Private key not found in wallet cache for address ${councilFundUtxo.address}`);
    }
    const builder = new TransactionBuilder({ provider })
        .addInput(contractUtxo, issuanceFundContract.unlock.issue())
        .addInput(councilFundUtxo, new SignatureTemplate(investPrivKey).unlockP2PKH());
    // we are assuming here that bch investment input is always the last input, paying for the trade in full
    cauldronPoolUtxos.forEach((utxo, index) => {
        const pkh = pools.active.find(pool => pool.txid === utxo.txid && pool.tx_pos === utxo.vout)?.owner_pkh;
        if (!pkh) {
            // user-owned BCH input from the cauldron swap — look up the correct key for this UTXO's address
            const userUtxo = userUtxos.find(u => u.txid === utxo.txid && u.vout === utxo.vout);
            const utxoPrivKey = userUtxo ? wallet.walletCache?.get(userUtxo.address)?.privateKey : undefined;
            if (!utxoPrivKey) {
                throw new Error(`Private key not found in wallet cache for cauldron input UTXO ${utxo.txid}:${utxo.vout}`);
            }
            builder.addInput(utxo, new SignatureTemplate(utxoPrivKey).unlockP2PKH());
            return;
        }
        builder.addInput(utxo, getCauldronPoolContractInstance(provider, hexToBin(pkh)).unlock.exchange());
    });
    builder
        .addOutput({
        to: toTokenAddress(issuanceFundContract.address),
        amount: contractUtxo.satoshis,
        token: {
            ...contractUtxo.token,
            amount: contractUtxo.token.amount - issue,
            nft: {
                capability: 'mutable',
                commitment: binToHex(Uint8Array.from([
                    ...padVmNumber(BigInt(deploymentTime), 4),
                    ...padVmNumber(BigInt(currentTime), 4),
                ])),
            },
        },
    })
        .addOutput({
        to: councilMultisigContract.tokenAddress,
        amount: 1000n,
        token: {
            category: olandoCategory,
            amount: cauldronTradeAdjustedTokenAmount, // council fund share
        }
    });
    proposedTx.libauth_generated_transaction.outputs.forEach((output, index) => {
        if (index === proposedTx.libauth_generated_transaction.outputs.length - 1) {
            return; // skip the last output, which is BCH change, we will recaulculate it later
        }
        if (index === proposedTx.libauth_generated_transaction.outputs.length - 2) {
            const copy = structuredClone(output);
            copy.valueSatoshis = 1000n; // set token output satoshis to 1000n
            copy.token.amount = cauldronTradeAdjustedTokenAmount; // 95% of the cauldron pool token output
            // force locking bytecode to match input[1] (councilFundUtxo), as required by the contract
            copy.lockingBytecode = privateKeyToP2pkhLockingBytecode({ privateKey: investPrivKey, throwErrors: true });
            builder.addOutput(libauthOutputToCashScriptOutput(copy));
            return;
        }
        builder.addOutput(libauthOutputToCashScriptOutput(output));
    });
    builder.setLocktime(Number(currentTime));
    const txSize = builder.build().length / 2;
    const change = builder.inputs.reduce((sum, input) => sum + input.satoshis, 0n) -
        builder.outputs.reduce((sum, output) => sum + (output.amount ?? 0n), 0n);
    builder.addOutput({
        to: wallet.getChangeAddress(),
        amount: change - BigInt(txSize) - 200n, // BCH change
    });
    // console.log("investTx:");
    // console.log(builder.bitauthUri());
    // console.log(await builder.send());
    if (send) {
        console.log("tx", builder.build());
        await builder.send();
    }
    else {
        console.log("not sending tx");
        // ensure we get an exception if the transaction is invalid
        builder.debug();
        console.log("tx", builder.build());
    }
    // {
    //   const txSize = builder.build().length / 2;
    //   const change = builder.inputs.reduce((sum, input) => sum + input.satoshis, 0n) -
    //     builder.outputs.reduce((sum, output) => sum + (output.amount ?? 0n), 0n);
    //   console.log(`Transaction size: ${txSize} bytes, change: ${change} satoshis, fee/byte ${Number(change) / txSize}`);
    // }
    return cauldronTradeAdjustedTokenAmount;
};
//# sourceMappingURL=invest.js.map