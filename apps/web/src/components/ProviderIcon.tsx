import anthropicIcon from '@lobehub/icons-static-svg/icons/anthropic.svg';
import deepseekIcon from '@lobehub/icons-static-svg/icons/deepseek-color.svg';
import googleIcon from '@lobehub/icons-static-svg/icons/google-color.svg';
import ollamaIcon from '@lobehub/icons-static-svg/icons/ollama.svg';
import openaiIcon from '@lobehub/icons-static-svg/icons/openai.svg';
import openrouterIcon from '@lobehub/icons-static-svg/icons/openrouter-color.svg';
import vllmIcon from '@lobehub/icons-static-svg/icons/vllm-color.svg';

/** LobeHub brand icons; `gemini` is the legacy id of `google`. */
const PROVIDER_ICONS: Record<string, string> = {
  anthropic: anthropicIcon,
  deepseek: deepseekIcon,
  gemini: googleIcon,
  google: googleIcon,
  ollama: ollamaIcon,
  openai: openaiIcon,
  openrouter: openrouterIcon,
  vllm: vllmIcon,
};

interface ProviderIconProps {
  provider: string;
  className?: string;
}

/** The provider's logo, or nothing when the id has no icon. */
export default function ProviderIcon({ provider, className = 'size-4' }: ProviderIconProps) {
  const src = PROVIDER_ICONS[provider];
  if (src === undefined) return null;

  return <img src={src} alt="" aria-hidden className={`shrink-0 object-contain ${className}`} />;
}
