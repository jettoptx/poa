/**
 * CLI: verify one PoA attestation receipt.
 *
 *   npx ts-node scripts/verify-receipt.ts receipt.json
 *   npx ts-node scripts/verify-receipt.ts --stdin < receipt.json
 *
 * Exit 0 on pass, 1 on fail, 2 on usage error.
 * Read-only. No keys. No payments.
 */

import * as fs from "fs";
import {
  ClusterName,
  renderDeliveryMarkdown,
  sha256Hex,
  verifyReceipt,
} from "../sdk/verify-receipt";

interface CliArgs {
  receiptPath?: string;
  stdin: boolean;
  rpcUrl?: string;
  cluster?: ClusterName;
  deliveryPath?: string;
  help: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { stdin: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    switch (token) {
      case "-h":
      case "--help":
        args.help = true;
        break;
      case "--stdin":
        args.stdin = true;
        break;
      case "--rpc":
        args.rpcUrl = argv[++i];
        break;
      case "--cluster": {
        const value = argv[++i];
        if (value !== "mainnet-beta" && value !== "devnet") {
          throw new Error("--cluster must be mainnet-beta or devnet");
        }
        args.cluster = value;
        break;
      }
      case "--delivery":
        args.deliveryPath = argv[++i];
        break;
      default:
        if (token.startsWith("-")) {
          throw new Error(`unknown flag: ${token}`);
        }
        if (args.receiptPath) {
          throw new Error("only one receipt argument is allowed");
        }
        args.receiptPath = token;
    }
  }
  return args;
}

function usage(): string {
  return [
    "Usage: npx ts-node scripts/verify-receipt.ts <receipt.json|attestation-pda> [options]",
    "       npx ts-node scripts/verify-receipt.ts --stdin [options]",
    "",
    "Options:",
    "  --rpc <url>                 Read-only Solana RPC (default: public cluster RPC)",
    "  --cluster mainnet-beta|devnet",
    "  --delivery <path>           Write delivery.md for an AgenC seller bot",
    "  --stdin                     Read the receipt from stdin",
    "",
    "Prints the verification JSON, including resultSha256.",
  ].join("\n");
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function main(): Promise<void> {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    console.error(usage());
    process.exit(2);
  }

  if (args.help) {
    console.log(usage());
    return;
  }

  let raw: unknown;
  if (args.stdin) {
    raw = await readStdin();
  } else if (args.receiptPath) {
    if (fs.existsSync(args.receiptPath)) {
      raw = fs.readFileSync(args.receiptPath, "utf8");
    } else {
      raw = args.receiptPath;
    }
  } else {
    console.error(usage());
    process.exit(2);
  }

  const result = await verifyReceipt(raw, {
    rpcUrl: args.rpcUrl ?? process.env.POA_RPC_URL,
    cluster: args.cluster,
  });

  const json = `${JSON.stringify(result, null, 2)}\n`;
  process.stdout.write(json);

  if (args.deliveryPath) {
    const markdown = renderDeliveryMarkdown(result);
    fs.writeFileSync(args.deliveryPath, markdown);
    const deliverySha256 = sha256Hex(markdown);
    process.stderr.write(`deliverySha256 ${deliverySha256}\n`);
  }

  process.exit(result.pass ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
});
