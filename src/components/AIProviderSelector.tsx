import { getAllProviders } from "../lib/ai/providers";
import type { AIProvider } from "../lib/ai/types";

interface AIProviderSelectorProps {
  selectedProvider: AIProvider;
  onProviderChange: (provider: AIProvider) => void;
}

const PROVIDER_LOGOS: Record<AIProvider, string> = {
  openai: "https://cdn.simpleicons.org/openai/000000",
  anthropic: "https://cdn.simpleicons.org/anthropic/000000",
  deepseek: "https://www.deepseek.com/favicon.ico",
  moonshot: "https://www.moonshot.cn/favicon.ico",
};

export default function AIProviderSelector({
  selectedProvider,
  onProviderChange,
}: AIProviderSelectorProps) {
  const providers = getAllProviders();

  return (
    <div className="ai-provider-selector">
      <label className="settings-label">AI Provider</label>
      <div className="provider-buttons">
        {providers.map((provider) => (
          <button
            key={provider.id}
            className={`provider-button ${
              selectedProvider === provider.id ? "active" : ""
            }`}
            onClick={() => onProviderChange(provider.id)}
            title={provider.name}
          >
            <img
              src={PROVIDER_LOGOS[provider.id]}
              alt={provider.name}
              className="provider-logo"
            />
            <span className="provider-name">{provider.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
