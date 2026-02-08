import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { AIProvider } from "../lib/ai/types";
import { getProvider } from "../lib/ai/providers";

interface APIKeyInputProps {
  provider: AIProvider;
  value: string;
  onChange: (value: string) => void;
  onSave: () => void;
}

export default function APIKeyInput({
  provider,
  value,
  onChange,
  onSave,
}: APIKeyInputProps) {
  const [showKey, setShowKey] = useState(false);
  const config = getProvider(provider);

  if (!config) return null;

  return (
    <div className="api-key-input-container">
      <label className="settings-label">{config.apiKeyLabel}</label>
      <div className="api-key-input-group">
        <input
          type={showKey ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onSave}
          placeholder={`Enter your ${config.name} API key`}
          className="settings-input"
        />
        <button
          type="button"
          onClick={() => setShowKey(!showKey)}
          className="toggle-visibility-btn"
          title={showKey ? "Hide API key" : "Show API key"}
        >
          {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {!value && (
        <p className="api-key-hint">
          <a
            href={getProviderDocsUrl(provider)}
            target="_blank"
            rel="noopener noreferrer"
            className="api-key-link"
          >
            Get API key
          </a>
        </p>
      )}
      {value && (
        <p className="api-key-hint" style={{ color: "#34C759" }}>
          ✓ Key configured
        </p>
      )}
    </div>
  );
}

function getProviderDocsUrl(provider: AIProvider): string {
  switch (provider) {
    case "openai":
      return "https://platform.openai.com/api-keys";
    case "anthropic":
      return "https://console.anthropic.com/settings/keys";
    case "deepseek":
      return "https://platform.deepseek.com/api_keys";
    case "moonshot":
      return "https://platform.moonshot.cn/console/api-keys";
    default:
      return "#";
  }
}
