import { useEffect, useState } from 'react'
import { connection, type ApiError, type Connection } from './api.ts'
import { Copy, Notice } from './parts.tsx'

export function Agents() {
  const [access, setAccess] = useState<Connection>()
  const [failure, setFailure] = useState<ApiError>()
  useEffect(() => { connection().then(setAccess, setFailure) }, [])
  const command = access && `claude mcp add --transport http wiblet ${access.url} --header "Authorization: Bearer ${access.key}"`
  return (
    <div className="screen reading">
      <h1>Agents</h1>
      <p>An agent that you connect here can do everything you can in this admin, publishing included. Its changes show as “Agent”.</p>
      {failure && <Notice tone="stop" title="The connection details didn’t load"><p>{failure.message}</p></Notice>}
      {access && command && (
        <>
          <h2>Connect Claude Code</h2>
          <p>Run this in a terminal on this computer.</p>
          <div className="command"><code>{command}</code><Copy text={command} label="Copy the command" /></div>
          <h2>Connect another agent</h2>
          <p>It needs to support MCP over HTTP and run on this computer.</p>
          <dl>
            <dt>Address</dt><dd><code>{access.url}</code></dd>
            <dt>Key</dt><dd><code>{access.key}</code></dd>
            <dt>How to send it</dt><dd>As the header <code>Authorization: Bearer</code>, then the key</dd>
          </dl>
          <p>Treat the key like a password. Anyone who has it can publish to your website from this computer.</p>
          <h2>What an agent can do</h2>
          <ul className="tools">{access.tools.map((tool) => <li key={tool.title}>{tool.title}{tool.goesLive && <span> (visitors see this)</span>}</li>)}</ul>
        </>
      )}
    </div>
  )
}
