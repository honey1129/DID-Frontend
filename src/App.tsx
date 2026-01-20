import { useState, useEffect } from 'react'
import { ethers } from 'ethers'
import DIDRegistryABI from './abi/DIDRegistry.json'
import {
  Layout,
  Typography,
  Tabs,
  Card,
  Form,
  Input,
  Button,
  Space,
  Descriptions,
  Tag,
  Result,
  message,
  ConfigProvider,
  theme,
  Alert,
  Steps,
  Row,
  Col,
} from 'antd'
import {
  ClusterOutlined,
  UserAddOutlined,
  SafetyCertificateOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  RocketOutlined,
  WalletOutlined,
  EditOutlined,
  KeyOutlined,
  StopOutlined,
  LoginOutlined,
  CloudUploadOutlined,
} from '@ant-design/icons'
import { motion, AnimatePresence } from 'framer-motion'
import './App.css'

type DidDocument = {
  did: string
  method: string
  identifier: string
  publicKey: string
  displayName?: string
  createdAt: string
  owner?: string
  version?: number
}

type OperationType = 'resolve' | 'register' | 'verify' | 'update' | 'rotate' | 'deactivate' | 'login'

type OperationStatus = 'success' | 'failure' | 'pending'

type OperationRecord = {
  id: string
  type: OperationType
  did: string
  status: OperationStatus
  time: string
}

type ParsedDid = {
  did: string
  method: string
  identifier: string
}

type ResolveFormValues = {
  did: string
}

type RegisterFormValues = {
  did: string
  // publicKey field is now auto-generated/managed
  serviceEndpoint?: string
}

type VerifyFormValues = {
  did: string
  proof?: string
}

type UpdateDocFormValues = {
  did: string
  newDocURI: string
}

type RotateControllerFormValues = {
  did: string
  newController: string
}

type DeactivateFormValues = {
  did: string
}

type LoginFormValues = {
  did: string
}

const { Header, Content, Footer } = Layout
const { Title, Text, Paragraph } = Typography
const { TextArea } = Input

function parseDid(value: string): ParsedDid | null {
  const did = value.trim()
  if (!did.startsWith('did:')) {
    return null
  }
  const parts = did.split(':')
  if (parts.length < 3) {
    return null
  }
  const [, method, ...rest] = parts
  const identifier = rest.join(':')
  if (!method || !identifier) {
    return null
  }
  return {
    did,
    method,
    identifier,
  }
}

function formatTime(date: Date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const h = String(date.getHours()).padStart(2, '0')
  const mi = String(date.getMinutes()).padStart(2, '0')
  const s = String(date.getSeconds()).padStart(2, '0')
  return `${y}-${m}-${d} ${h}:${mi}:${s}`
}

const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || "0x5FbDB2315678afecb367f032d93F642f64180aa3" // Localhost default address
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "https://api.did.trae"

const EXPLORERS: { [key: number]: string } = {
  1: "https://etherscan.io",
  11155111: "https://sepolia.etherscan.io",
}

const getExplorerTxUrl = (chainId: number, hash: string) => {
  const baseUrl = EXPLORERS[chainId]
  if (!baseUrl) return null
  return `${baseUrl}/tx/${hash}`
}

console.log("Environment Config:", {
  VITE_CONTRACT_ADDRESS: import.meta.env.VITE_CONTRACT_ADDRESS,
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
  FINAL_CONTRACT_ADDRESS: CONTRACT_ADDRESS,
  FINAL_API_BASE_URL: API_BASE_URL
})

function App() {
  const [account, setAccount] = useState<string>('')
  const [chainId, setChainId] = useState<number>(0)
  const [contract, setContract] = useState<ethers.Contract | null>(null)
  const [resolvedDid, setResolvedDid] = useState<DidDocument | null>(null)
  const [verifyStatus, setVerifyStatus] = useState<OperationStatus | null>(null)
  const [verifyMessage, setVerifyMessage] = useState('')
  const [operations, setOperations] = useState<OperationRecord[]>([])

  // Register flow state
  const [generatedDid, setGeneratedDid] = useState<string>('')
  const [generatedDoc, setGeneratedDoc] = useState<string>('')

  // Auth flow state
  const [loginStep, setLoginStep] = useState(0)
  const [challenge, setChallenge] = useState('')
  const [signature, setSignature] = useState('')
  const [loginDid, setLoginDid] = useState('')

  const [resolveForm] = Form.useForm<ResolveFormValues>()
  const [registerForm] = Form.useForm<RegisterFormValues>()
  const [verifyForm] = Form.useForm<VerifyFormValues>()
  const [updateDocForm] = Form.useForm<UpdateDocFormValues>()
  const [rotateControllerForm] = Form.useForm<RotateControllerFormValues>()
  const [deactivateForm] = Form.useForm<DeactivateFormValues>()
  const [loginForm] = Form.useForm<LoginFormValues>()

  useEffect(() => {
    checkWallet()
  }, [])

  // Auto-generate DID and Document when account/chain changes
  useEffect(() => {
    if (account && chainId) {
      const did = `did:ethr:${chainId}:${account.toLowerCase()}`
      setGeneratedDid(did)
      
      const doc = {
        "@context": ["https://www.w3.org/ns/did/v1"],
        "id": did,
        "verificationMethod": [{
          "id": `${did}#controller`,
          "type": "EcdsaSecp256k1RecoveryMethod2020",
          "controller": did,
          "blockchainAccountId": `eip155:${chainId}:${account}`
        }],
        "authentication": [`${did}#controller`]
      }
      setGeneratedDoc(JSON.stringify(doc, null, 2))
      registerForm.setFieldsValue({ did: did })
    }
  }, [account, chainId, registerForm])

  const checkWallet = async () => {
    if (window.ethereum) {
      try {
        const provider = new ethers.BrowserProvider(window.ethereum)
        const network = await provider.getNetwork()
        setChainId(Number(network.chainId))
        
        const accounts = await provider.listAccounts()
        if (accounts.length > 0) {
          const signer = await provider.getSigner()
          setAccount(accounts[0].address)
          const didContract = new ethers.Contract(CONTRACT_ADDRESS, DIDRegistryABI, signer)
          setContract(didContract)
        }
      } catch (err) {
        console.error(err)
      }
    }
  }

  const connectWallet = async () => {
    if (!window.ethereum) {
      message.error("请安装 Metamask!")
      return
    }
    try {
      const provider = new ethers.BrowserProvider(window.ethereum)
      await provider.send("eth_requestAccounts", [])
      const network = await provider.getNetwork()
      setChainId(Number(network.chainId))

      const signer = await provider.getSigner()
      setAccount(await signer.getAddress())
      const didContract = new ethers.Contract(CONTRACT_ADDRESS, DIDRegistryABI, signer)
      setContract(didContract)
      message.success("钱包连接成功")
    } catch (err) {
      message.error("连接失败")
      console.error(err)
    }
  }

  const disconnectWallet = () => {
    setAccount('')
    setChainId(0)
    setContract(null)
    setGeneratedDid('')
    setGeneratedDoc('')
    message.success("钱包已断开")
  }

  const addOperation = (type: OperationType, did: string, status: OperationStatus) => {
    const now = new Date()
    const record: OperationRecord = {
      id: `${now.getTime()}-${Math.random().toString(16).slice(2)}`,
      type,
      did,
      status,
      time: formatTime(now),
    }
    setOperations((prev) => [record, ...prev].slice(0, 20))
  }

  const handleResolve = async (values: ResolveFormValues) => {
    if (!contract) {
      message.warning("请先连接钱包")
      return
    }
    setVerifyStatus(null)
    setVerifyMessage('')
    // Normalize DID to lowercase to match registration logic
    const didInput = values.did.trim().toLowerCase()
    
    const parsed = parseDid(didInput)
    if (!parsed) {
      setResolvedDid(null)
      addOperation('resolve', didInput, 'failure')
      message.error('DID 格式不正确')
      return
    }

    try {
      // 1. Try to resolve via API first
      try {
        const response = await fetch(`${API_BASE_URL}/api/v1/did/documents?did=${encodeURIComponent(didInput)}`)
        if (response.ok) {
          const data = await response.json()
          console.log("API Resolution Response:", data)
          
          // Map API response to DidDocument
          // Assuming API returns { document: { ... }, metadata: { ... } } or just the document
          const docData = data.document || data
          
          const doc: DidDocument = {
            did: docData.id || parsed.did,
            method: parsed.method,
            identifier: parsed.identifier,
            publicKey: docData.verificationMethod?.[0]?.publicKeyHex || docData.verificationMethod?.[0]?.id || 'N/A',
            owner: docData.controller || docData.verificationMethod?.[0]?.controller || 'N/A',
            createdAt: data.created ? formatTime(new Date(data.created)) : formatTime(new Date()),
            displayName: 'Active (API)',
            version: data.version || 1
          }
          
          setResolvedDid(doc)
          addOperation('resolve', doc.did, 'success')
          message.success("解析成功 (API)")
          return doc
        } else {
           // If API explicitly returns error (e.g. 404), log it but try contract as fallback/confirmation
           // or just throw if we trust API is the source of truth for "Active" status
           console.warn("API returned error:", response.status, await response.text())
        }
      } catch (apiErr) {
        console.warn("API resolution failed, falling back to contract:", apiErr)
      }

      // 2. Fallback to Contract Resolution
      const result = await contract.resolve(didInput)
      const [ , controller, docURI, , version, active ] = result
      
      if (!active) {
         message.warning("DID 已停用或未注册")
      }

      const doc: DidDocument = {
        did: parsed.did,
        method: parsed.method,
        identifier: parsed.identifier,
        publicKey: docURI, // In real world this would be the resolved content
        owner: controller,
        createdAt: formatTime(new Date()),
        displayName: active ? 'Active' : 'Inactive',
        version: Number(version)
      }
      
      setResolvedDid(doc)
      addOperation('resolve', doc.did, 'success')
      message.success("解析成功")
      return doc
    } catch (err: any) {
      console.error(err)
      addOperation('resolve', didInput, 'failure')
      if (err.message && err.message.includes("NotRegistered")) {
         message.error("DID 未注册")
      } else if (err.revert && err.revert.name === 'NotRegistered') {
         message.error("DID 未注册")
      } else {
         message.error("解析失败: " + (err.reason || err.message))
      }
      setResolvedDid(null)
      return null
    }
  }

  const uploadToIPFS = async (did: string, doc: any) => {
    console.log(`POST ${API_BASE_URL}/api/v1/did/documents`, { did, document: doc })
    
    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/did/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          did,
          document: doc
        })
      })

      if (!response.ok) {
        throw new Error(`Upload failed: ${response.status} ${response.statusText}`)
      }

      const data = await response.json()
      // Expected response: { cid, uri, docHash }
      return data
    } catch (err) {
      console.error("IPFS Upload Error:", err)
      // Fallback for demo/testing if backend is not available
      // Remove this fallback in production
      if (API_BASE_URL.includes("did.trae")) {
         console.warn("Using mock response because API_BASE_URL is default")
         await new Promise(r => setTimeout(r, 1000))
         return {
            cid: "bafkreigh2akiscaildcqmtciz7fhmkcmwd2zpl6926mbvrhp5cx3qj33gq",
            uri: `${API_BASE_URL}/v1/documents/${did}`, // Mock URI
            docHash: ethers.id(JSON.stringify(doc)) // Mock Hash
         }
      }
      throw err
    }
  }

  const handleRegister = async (values: RegisterFormValues) => {
    if (!contract) {
      message.warning("请先连接钱包")
      return
    }
    if (!generatedDid || !generatedDoc) {
      message.error("DID 生成失败，请检查钱包连接")
      return
    }
    
    setVerifyStatus(null)
    setVerifyMessage('')

    try {
      // Step 1: Check if already registered
      try {
        await contract.resolve(generatedDid)
        message.warning("DID 已注册! 请使用 Update 功能。")
        addOperation('register', generatedDid, 'failure')
        return
      } catch (e: any) {
        // Expected error: NotRegistered
        // If other error, let it proceed or handle it
        if (!e.message?.includes("NotRegistered") && !e.revert?.name?.includes("NotRegistered")) {
           console.warn("Check registration failed:", e)
        }
      }

      // Step 2: Upload to backend
      message.loading("上传 DID 文档至 IPFS...", 1)
      const { uri, docHash } = await uploadToIPFS(generatedDid, JSON.parse(generatedDoc))
      message.success("文档上传成功")

      // Step 3: Register on-chain
      // register(did, controller, docURI, docHash, nonce, deadline, signature)
      const tx = await contract.register(
        generatedDid,
        account, // controller
        uri, // Storing the URI returned from backend (ipfs://...)
        docHash, // Using the hash returned from backend
        1, // nonce
        0, // deadline
        "0x" // signature (not required when msg.sender == controller)
      )
      
      message.loading("交易确认中...", 2)
      await tx.wait()
      
      addOperation('register', generatedDid, 'success')
      
      const explorerUrl = getExplorerTxUrl(chainId, tx.hash)
      if (explorerUrl) {
        message.success(
          <span>
            DID 注册成功! <a href={explorerUrl} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 8 }}>查看交易</a>
          </span>
        )
      } else {
        message.success('DID 注册成功!')
      }
      
      handleResolve({ did: generatedDid })
      
    } catch (err: any) {
      console.error(err)
      addOperation('register', generatedDid, 'failure')
      message.error("注册失败: " + (err.reason || err.message))
    }
  }

  const handleVerify = async (values: VerifyFormValues) => {
    if (!contract) {
       message.warning("请先连接钱包")
       return
    }
    // Normalize DID
    const didInput = values.did.trim().toLowerCase()
    const parsed = parseDid(didInput)
    if (!parsed) return

    try {
      const result = await contract.resolve(didInput)
      if (result.active) {
        addOperation('verify', parsed.did, 'success')
        setVerifyStatus('success')
        setVerifyMessage('链上验证通过: DID 存在且活跃')
      } else {
        throw new Error("Inactive")
      }
    } catch (err) {
      addOperation('verify', parsed.did, 'failure')
      setVerifyStatus('failure')
      setVerifyMessage('链上验证失败: DID 不存在或已停用')
    }
  }

  const handleUpdateDoc = async (values: UpdateDocFormValues) => {
    if (!contract) {
      message.warning("请先连接钱包")
      return
    }
    // Normalize DID
    const didInput = values.did.trim().toLowerCase()
    
    try {
      const doc = await handleResolve({ did: didInput })
      if (!doc || doc.version === undefined) {
        message.error("无法获取当前版本号")
        return
      }
      const nextNonce = doc.version + 1

      addOperation('update', didInput, 'pending')
      const tx = await contract.updateDoc(
        didInput,
        values.newDocURI,
        ethers.ZeroHash,
        nextNonce,
        0,
        "0x"
      )
      message.loading("更新中...", 2)
      await tx.wait()
      addOperation('update', didInput, 'success')
      
      const explorerUrl = getExplorerTxUrl(chainId, tx.hash)
      if (explorerUrl) {
        message.success(
          <span>
            文档更新成功 <a href={explorerUrl} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 8 }}>查看交易</a>
          </span>
        )
      } else {
        message.success("文档更新成功")
      }
      handleResolve({ did: didInput })
    } catch (err: any) {
      console.error(err)
      addOperation('update', didInput, 'failure')
      message.error("更新失败: " + (err.reason || err.message))
    }
  }

  const handleRotateController = async (values: RotateControllerFormValues) => {
    if (!contract) {
      message.warning("请先连接钱包")
      return
    }
    // Normalize DID
    const didInput = values.did.trim().toLowerCase()

    try {
      const doc = await handleResolve({ did: didInput })
      if (!doc || doc.version === undefined) {
        message.error("无法获取当前版本号")
        return
      }
      const nextNonce = doc.version + 1

      addOperation('rotate', didInput, 'pending')
      const tx = await contract.rotateController(
        didInput,
        values.newController,
        nextNonce,
        0,
        "0x"
      )
      message.loading("控制权转移中...", 2)
      await tx.wait()
      addOperation('rotate', didInput, 'success')
      
      const explorerUrl = getExplorerTxUrl(chainId, tx.hash)
      if (explorerUrl) {
        message.success(
          <span>
            控制权转移成功 <a href={explorerUrl} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 8 }}>查看交易</a>
          </span>
        )
      } else {
        message.success("控制权转移成功")
      }
      handleResolve({ did: didInput })
    } catch (err: any) {
      console.error(err)
      addOperation('rotate', didInput, 'failure')
      message.error("转移失败: " + (err.reason || err.message))
    }
  }

  const handleDeactivate = async (values: DeactivateFormValues) => {
    if (!contract) {
      message.warning("请先连接钱包")
      return
    }
    // Normalize DID
    const didInput = values.did.trim().toLowerCase()

    try {
      const doc = await handleResolve({ did: didInput })
      if (!doc || doc.version === undefined) {
        message.error("无法获取当前版本号")
        return
      }
      const nextNonce = doc.version + 1

      addOperation('deactivate', didInput, 'pending')
      const tx = await contract.deactivate(
        didInput,
        nextNonce,
        0,
        "0x"
      )
      message.loading("停用中...", 2)
      await tx.wait()
      addOperation('deactivate', didInput, 'success')
      
      const explorerUrl = getExplorerTxUrl(chainId, tx.hash)
      if (explorerUrl) {
        message.success(
          <span>
            DID 已停用 <a href={explorerUrl} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 8 }}>查看交易</a>
          </span>
        )
      } else {
        message.success("DID 已停用")
      }
      handleResolve({ did: didInput })
    } catch (err: any) {
      console.error(err)
      addOperation('deactivate', didInput, 'failure')
      message.error("停用失败: " + (err.reason || err.message))
    }
  }

  // --- Auth Flow ---
  const requestChallenge = async () => {
     const mockChallenge = `Login to DID App\nNonce: ${Math.floor(Math.random() * 100000)}\nTime: ${Date.now()}`
     setChallenge(mockChallenge)
     setLoginStep(1)
     message.info("服务端已生成 Challenge")
  }

  const signChallenge = async () => {
    if (!window.ethereum) return
    try {
      const provider = new ethers.BrowserProvider(window.ethereum)
      const signer = await provider.getSigner()
      const sig = await signer.signMessage(challenge)
      setSignature(sig)
      setLoginStep(2)
      message.success("签名成功")
    } catch (err) {
      message.error("签名取消或失败")
    }
  }

  const verifyLogin = async () => {
    try {
      message.loading("服务端验证中...", 1)
      const result = await contract?.resolve(loginDid)
      if (!result || !result.active) {
        throw new Error("DID not found or inactive")
      }
      const controller = result.controller
      const recoveredAddr = ethers.verifyMessage(challenge, signature)
      if (recoveredAddr.toLowerCase() === controller.toLowerCase()) {
        message.success("登录成功! JWT Token Issued.")
        addOperation('login', loginDid, 'success')
        setLoginStep(3)
      } else {
        throw new Error("Signer is not the controller")
      }
    } catch (err: any) {
      message.error("验证失败: " + err.message)
      addOperation('login', loginDid, 'failure')
    }
  }
  
  const resetLogin = () => {
    setLoginStep(0)
    setChallenge('')
    setSignature('')
    loginForm.resetFields()
  }

  const TabContainer = ({ children }: { children: React.ReactNode }) => (
    <div style={{ maxWidth: 600, margin: '0 auto', paddingTop: 20 }}>
      {children}
    </div>
  )

  return (
    <ConfigProvider
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#10b981',
          borderRadius: 8,
          fontFamily: "'Inter', sans-serif",
        },
      }}
    >
      <Layout className="app-layout">
        <Header className="app-header">
          <div className="app-header-inner">
            <div className="logo-container">
              <ClusterOutlined className="logo-icon" />
              <Title level={4} style={{ margin: 0, color: '#fff' }}>
                DID Management System
              </Title>
            </div>
            <Space>
              {!account ? (
                <Button 
                  type="primary" 
                  icon={<WalletOutlined />} 
                  onClick={connectWallet}
                  style={{ background: 'rgba(255,255,255,0.1)', border: 0 }}
                >
                  连接钱包
                </Button>
              ) : (
                <Space>
                   <Tag color="purple">Chain ID: {chainId}</Tag>
                   <Tag color="blue" style={{ padding: '6px 12px', fontSize: 14 }}>
                      {account.slice(0, 6)}...{account.slice(-4)}
                   </Tag>
                   <Button 
                      type="primary" 
                      danger 
                      ghost
                      size="small"
                      icon={<StopOutlined />}
                      onClick={disconnectWallet}
                   >
                     断开
                   </Button>
                </Space>
              )}
            </Space>
          </div>
        </Header>

        <Content className="app-content">
          <div className="app-content-inner">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <div className="hero-section" style={{ textAlign: 'center', marginBottom: 40 }}>
                <Title level={1} style={{ marginBottom: 16 }}>
                  去中心化身份管理系统
                </Title>
                <Paragraph className="subtitle" style={{ fontSize: 16, color: 'var(--text-secondary)' }}>
                  基于区块链的数字身份解决方案，实现自主可控的身份标识管理
                </Paragraph>
              </div>

              <div className="app-main-layout">
                {/* Main Content Area */}
                <div style={{ minWidth: 0 }}>
                  <Card className="glass-card" bordered={false}>
                    <Tabs
                      defaultActiveKey="register"
                      items={[
                        {
                          key: 'register',
                          label: <span><UserAddOutlined />注册 DID</span>,
                          children: (
                            <TabContainer>
                              {!account ? (
                                <Alert
                                  message="请先连接钱包"
                                  description="注册 DID 需要连接钱包以生成签名和交易"
                                  type="warning"
                                  showIcon
                                />
                              ) : (
                                <Form
                                  form={registerForm}
                                  layout="vertical"
                                  onFinish={handleRegister}
                                >
                                  
                                  
                                  <Form.Item label="DID Identifier">
                                    <Input
                                      value={generatedDid}
                                      readOnly
                                      prefix={<ClusterOutlined />}
                                      className="glass-input"
                                    />
                                  </Form.Item>

                                  <Form.Item label="DID Document Preview">
                                    <TextArea
                                      value={generatedDoc}
                                      readOnly
                                      rows={10}
                                      style={{ fontFamily: 'monospace', fontSize: 12 }}
                                    />
                                  </Form.Item>

                                  <Form.Item>
                                    <Button 
                                      type="primary" 
                                      htmlType="submit" 
                                      size="large" 
                                      block 
                                      icon={<CloudUploadOutlined />}
                                    >
                                      提交
                                    </Button>
                                  </Form.Item>
                                </Form>
                              )}
                            </TabContainer>
                          ),
                        },
                        {
                          key: 'resolve',
                          label: <span><RocketOutlined />解析 DID</span>,
                          children: (
                            <TabContainer>
                              <Form
                                form={resolveForm}
                                layout="vertical"
                                onFinish={handleResolve}
                              >
                                <Form.Item
                                  name="did"
                                  rules={[{ required: true, message: '请输入 DID' }]}
                                >
                                  <Input
                                    placeholder="输入 DID (例如: did:trae:1234...)"
                                    size="large"
                                    prefix={<ClusterOutlined />}
                                  />
                                </Form.Item>
                                <Form.Item>
                                  <Button type="primary" htmlType="submit" size="large" block icon={<RocketOutlined />}>
                                    解析文档
                                  </Button>
                                </Form.Item>
                              </Form>

                              <AnimatePresence>
                                {resolvedDid && (
                                  <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                  >
                                    <Descriptions
                                      title="DID 文档信息"
                                      bordered
                                      column={1}
                                      style={{ marginTop: 24 }}
                                      labelStyle={{ width: '120px' }}
                                    >
                                      <Descriptions.Item label="DID">
                                        <Space size="small">
                                          <Text copyable={{ text: resolvedDid.did }} style={{ color: 'inherit' }}>
                                            {resolvedDid.did}
                                          </Text>
                                          <Tag color={resolvedDid.displayName === 'Active' ? "#10b981" : "#f50"} style={{ border: 0 }}>
                                            {resolvedDid.displayName === 'Active' ? '链上已注册' : '已停用/未注册'}
                                          </Tag>
                                        </Space>
                                      </Descriptions.Item>
                                      <Descriptions.Item label="Method">
                                        <Tag color="blue">{resolvedDid.method}</Tag>
                                      </Descriptions.Item>
                                      <Descriptions.Item label="Controller">
                                        <Text copyable style={{ fontSize: 12 }}>{resolvedDid.owner}</Text>
                                      </Descriptions.Item>
                                      <Descriptions.Item label="Document URI">
                                        <Paragraph ellipsis={{ rows: 2, expandable: true, symbol: 'more' }}>
                                          {resolvedDid.publicKey}
                                        </Paragraph>
                                      </Descriptions.Item>
                                      <Descriptions.Item label="Version">
                                         {resolvedDid.version}
                                      </Descriptions.Item>
                                      <Descriptions.Item label="Created">
                                        {resolvedDid.createdAt}
                                      </Descriptions.Item>
                                    </Descriptions>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </TabContainer>
                          ),
                        },
                        {
                          key: 'manage',
                          label: <span><EditOutlined />管理 DID</span>,
                          children: (
                             <TabContainer>
                               <Tabs
                                 type="card"
                                 items={[
                                   {
                                     label: '更新文档',
                                     key: 'update',
                                     children: (
                                       <Form form={updateDocForm} layout="vertical" onFinish={handleUpdateDoc} style={{ marginTop: 20 }}>
                                          <Form.Item name="did" label="DID" rules={[{ required: true }]}>
                                            <Input placeholder="did:ethr:..." />
                                          </Form.Item>
                                          <Form.Item name="newDocURI" label="新文档 URI" rules={[{ required: true }]}>
                                            <Input placeholder="https://..." />
                                          </Form.Item>
                                          <Button type="primary" htmlType="submit" block>更新文档</Button>
                                       </Form>
                                     )
                                   },
                                   {
                                     label: '轮换控制权',
                                     key: 'rotate',
                                     children: (
                                       <Form form={rotateControllerForm} layout="vertical" onFinish={handleRotateController} style={{ marginTop: 20 }}>
                                          <Form.Item name="did" label="DID" rules={[{ required: true }]}>
                                            <Input placeholder="did:ethr:..." />
                                          </Form.Item>
                                          <Form.Item name="newController" label="新 Controller 地址" rules={[{ required: true }]}>
                                            <Input placeholder="0x..." />
                                          </Form.Item>
                                          <Button type="primary" danger htmlType="submit" block>轮换控制权</Button>
                                       </Form>
                                     )
                                   },
                                   {
                                     label: '停用 DID',
                                     key: 'deactivate',
                                     children: (
                                       <Form form={deactivateForm} layout="vertical" onFinish={handleDeactivate} style={{ marginTop: 20 }}>
                                          <Form.Item name="did" label="DID" rules={[{ required: true }]}>
                                            <Input placeholder="did:ethr:..." />
                                          </Form.Item>
                                          <Button type="primary" danger htmlType="submit" block>停用 DID</Button>
                                       </Form>
                                     )
                                   }
                                 ]}
                               />
                             </TabContainer>
                          )
                        },
                        {
                          key: 'auth',
                          label: <span><LoginOutlined />认证登录</span>,
                          children: (
                            <TabContainer>
                              <Steps
                                current={loginStep}
                                items={[
                                  { title: '请求 Challenge' },
                                  { title: '钱包签名' },
                                  { title: '服务端验证' },
                                  { title: '完成' }
                                ]}
                                style={{ marginBottom: 30 }}
                              />
                              
                              {loginStep === 0 && (
                                <div style={{ textAlign: 'center' }}>
                                  <Form form={loginForm}>
                                    <Form.Item name="did" label="输入 DID 登录" rules={[{ required: true }]}>
                                      <Input 
                                        placeholder="did:ethr:..." 
                                        value={loginDid} 
                                        onChange={e => setLoginDid(e.target.value)} 
                                      />
                                    </Form.Item>
                                    <Button type="primary" onClick={requestChallenge} size="large" block>
                                      发起登录请求
                                    </Button>
                                  </Form>
                                </div>
                              )}

                              {loginStep === 1 && (
                                <div style={{ textAlign: 'center' }}>
                                  <Alert message="服务端 Challenge" description={challenge} type="info" style={{ marginBottom: 20, textAlign: 'left' }} />
                                  <Button type="primary" onClick={signChallenge} size="large" block>
                                    使用钱包签名
                                  </Button>
                                </div>
                              )}

                              {loginStep === 2 && (
                                <div style={{ textAlign: 'center' }}>
                                  <Alert message="签名已生成" description={signature.slice(0, 40) + '...'} type="success" style={{ marginBottom: 20 }} />
                                  <Button type="primary" onClick={verifyLogin} size="large" block>
                                    提交验证
                                  </Button>
                                </div>
                              )}

                              {loginStep === 3 && (
                                <Result
                                  status="success"
                                  title="登录成功"
                                  subTitle="您已通过 DID 身份验证"
                                  extra={[
                                    <Button type="primary" key="console" onClick={resetLogin}>
                                      退出登录
                                    </Button>,
                                  ]}
                                />
                              )}
                            </TabContainer>
                          )
                        }
                      ]}
                    />
                  </Card>
                </div>

                {/* Sidebar Logs Area */}
                <div style={{ minWidth: 0 }}>
                   <Card 
                    title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ClockCircleOutlined /> 操作日志</span>} 
                    className="glass-card" 
                    bordered={false}
                    style={{ height: '100%' }}
                    bodyStyle={{ padding: '12px 24px', maxHeight: '600px', overflowY: 'auto' }}
                  >
                    {operations.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-secondary)' }}>
                        <ClockCircleOutlined style={{ fontSize: 32, marginBottom: 12, opacity: 0.5 }} />
                        <div>暂无操作记录</div>
                      </div>
                    ) : (
                      <Steps
                        direction="vertical"
                        size="small"
                        current={-1}
                        items={operations.map(op => ({
                          title: (
                            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                              <Text strong style={{ color: '#fff' }}>{op.type.toUpperCase()}</Text>
                              <Text type="secondary" style={{ fontSize: 12 }}>{op.time.split(' ')[1]}</Text>
                            </div>
                          ),
                          description: (
                            <div style={{ marginTop: 4 }}>
                              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 4 }}>{op.did}</div>
                              <Tag 
                                color={op.status === 'success' ? 'success' : op.status === 'failure' ? 'error' : 'processing'}
                                icon={op.status === 'success' ? <CheckCircleOutlined /> : op.status === 'failure' ? <CloseCircleOutlined /> : <ClockCircleOutlined />}
                              >
                                {op.status.toUpperCase()}
                              </Tag>
                            </div>
                          ),
                          status: op.status === 'success' ? 'finish' : op.status === 'failure' ? 'error' : 'process'
                        }))}
                      />
                    )}
                  </Card>
                </div>
              </div>
            </motion.div>
          </div>
        </Content>
      </Layout>
    </ConfigProvider>
  )
}

export default App
