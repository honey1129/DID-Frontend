# Trae DID Registry Frontend

一个基于 **Ethereum** 和 **IPFS** 的去中心化身份 (DID) 管理系统前端项目。该系统允许用户使用以太坊钱包（如 MetaMask）注册、管理和解析符合 W3C 标准的 DID 文档。

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![React](https://img.shields.io/badge/React-19.0-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)
![Vite](https://img.shields.io/badge/Vite-7.2-646CFF)

## ✨ 主要功能

*   **🔗 钱包连接**: 支持 MetaMask 等以太坊钱包连接。
*   **📝 DID 注册**:
    *   基于 `did:ethr` 方法自动生成 DID。
    *   支持将 DID 文档元数据上传至 IPFS（通过后端 API）。
    *   链上注册 DID 锚点。
*   **🔍 DID 解析**:
    *   **混合解析策略**: 优先通过后端 API 解析，失败时自动降级为直接查询智能合约。
    *   支持解析 DID 文档内容、Controller 和版本信息。
*   **⚙️ DID 管理**:
    *   **更新文档**: 更新 DID 文档的 IPFS URI。
    *   **转移控制权**: 将 DID 的控制权转移给新的以太坊地址。
    *   **停用 DID**: 在链上标记 DID 为非活跃状态。
*   **🔐 身份认证**:
    *   实现了基于 Challenge-Response 的登录流程（签名验证）。
*   **📡 交易追踪**: 操作成功后提供区块链浏览器（Etherscan/Sepolia）的交易详情链接。

## 🛠 技术栈

*   **前端框架**: React 19 + TypeScript
*   **构建工具**: Vite
*   **UI 组件库**: Ant Design 6.0 + Framer Motion (动画)
*   **Web3 交互**: Ethers.js v6
*   **智能合约开发**: Hardhat
*   **样式**: CSS Modules (App.css)

## 🚀 快速开始

### 1. 环境准备

确保您的开发环境已安装：
*   [Node.js](https://nodejs.org/) (推荐 v18+)
*   [MetaMask](https://metamask.io/) 浏览器插件

### 2. 安装依赖

```bash
npm install
```

### 3. 环境配置

在项目根目录下创建 `.env` 文件（参考 `.env.example`）：

```env
# 智能合约地址 (本地或测试网)
VITE_CONTRACT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3

# 后端 API 地址 (用于 IPFS 上传和解析加速)
# 本地开发时通常配合 Vite Proxy 使用
VITE_API_BASE_URL=
```

### 4. 启动开发服务器

```bash
npm run dev
```

应用将在 `http://localhost:5173` 启动。

### 5. 编译合约 (可选)

如果您需要修改或重新部署合约：

```bash
npx hardhat compile
```

## 📂 项目结构

```
did-frontend/
├── contracts/          # Solidity 智能合约 (DIDRegistry.sol)
├── scripts/            # 工具脚本 (如 debug_did.js)
├── src/
│   ├── abi/            # 合约 ABI 文件
│   ├── assets/         # 静态资源
│   ├── App.tsx         # 主应用逻辑 (包含所有 DID 操作)
│   ├── main.tsx        # 入口文件
│   └── vite-env.d.ts   # Vite 类型定义
├── .env                # 环境变量
├── hardhat.config.ts   # Hardhat 配置
├── package.json        # 项目依赖
└── vite.config.ts      # Vite 配置 (包含 Proxy 设置)
```

## 📝 核心逻辑说明

### 解析策略 (Resolution Strategy)
为了提高性能并获取完整的文档数据，解析器 (`handleResolve`) 遵循以下逻辑：
1.  **尝试 API**: 请求 `GET /api/v1/did/documents?did={did}`。
2.  **链上回退**: 如果 API 不可用或返回 404，则直接调用合约的 `resolve(did)` 方法读取链上状态（Controller, DocURI, Active Status）。

### 大小写敏感处理
由于以太坊地址不区分大小写但合约哈希计算区分，前端在所有交互前会自动将 DID 字符串标准化为 **小写**，以避免 `NotRegistered` 错误。

## 🤝 贡献

欢迎提交 Issue 或 Pull Request 来改进这个项目！

## 📄 许可证

MIT License
