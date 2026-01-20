
import { ethers } from 'ethers';
import fs from 'fs';

// Public Sepolia RPC
const RPC_URL = "https://ethereum-sepolia-rpc.publicnode.com"; 
// Backup: https://rpc.sepolia.org
// Backup: https://1rpc.io/sepolia

const provider = new ethers.JsonRpcProvider(RPC_URL);
const contractAddress = "0xCCA87a760F78604DD4ECfA4BBa5B1D2439d2D7AC";

const abi = [
  "function resolve(string did) view returns (bytes32, address, string, bytes32, uint64, bool)",
  "function didKeyOf(string did) pure returns (bytes32)",
  "error NotRegistered(bytes32 didKey)"
];

const contract = new ethers.Contract(contractAddress, abi, provider);

const mixedCaseDID = "did:ethr:11155111:0x23485356521bEe93434D75535614A4B662258deB";
const lowerCaseDID = mixedCaseDID.toLowerCase();

async function main() {
  console.log("Checking contract code...");
  const code = await provider.getCode(contractAddress);
  if (code === "0x") {
    console.error("No contract found at", contractAddress);
    return;
  }
  console.log("Contract exists.");

  console.log("\nChecking Mixed Case:", mixedCaseDID);
  try {
    const res = await contract.resolve(mixedCaseDID);
    console.log("Found:", res);
  } catch (e) {
    console.log("Error resolving mixed case:", e.message);
    if (e.data) console.log("Revert data:", e.data);
    if (e.revert) console.log("Revert name:", e.revert.name);
  }

  console.log("\nChecking Lower Case:", lowerCaseDID);
  try {
    const res = await contract.resolve(lowerCaseDID);
    console.log("Found:", res);
  } catch (e) {
    console.log("Error resolving lower case:", e.message);
    if (e.data) console.log("Revert data:", e.data);
    if (e.revert) console.log("Revert name:", e.revert.name);
  }
}

main().catch(console.error);
