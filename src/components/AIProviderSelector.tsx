import { getAllProviders } from "../lib/ai/providers";
import type { AIProvider } from "../lib/ai/types";
import ProviderIcon from "./ProviderIcons";

interface AIProviderSelectorProps {
  selectedProvider: AIProvider;
  onProviderChange: (provider: AIProvider) => void;
}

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
            <div className="provider-logo">
              <ProviderIcon provider={provider.id} size={32} />
            </div>
            <span className="provider-name">{provider.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
