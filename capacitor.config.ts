import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "br.com.pokedexchecklist.tcg",
  appName: "Pokédex TCG",
  webDir: "dist",
  android: {
    allowMixedContent: false,
  },
};

export default config;
