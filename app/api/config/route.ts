import { NextRequest, NextResponse } from "next/server";
import { readConfig, writeConfig, AppConfig } from "@/lib/config";
import { isValidCopilotModel } from "@/lib/copilot-models";

export async function GET() {
  try {
    const config = readConfig();
    // Mask tokens for display
    const masked = {
      ...config,
      jira: {
        ...config.jira,
        apiToken: config.jira.apiToken ? "••••••••" : "",
        password: config.jira.password ? "••••••••" : "",
      },
      confluence: {
        ...config.confluence,
        apiToken: config.confluence.apiToken ? "••••••••" : "",
        password: config.confluence.password ? "••••••••" : "",
      },
      teams: {
        ...config.teams,
        defaultWebhookUrl: config.teams.defaultWebhookUrl
          ? config.teams.defaultWebhookUrl.slice(0, 40) + "…"
          : "",
      },
    };
    return NextResponse.json({ success: true, config: masked });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: String(err) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const existing = readConfig();

    if (body.steering?.aiProvider !== undefined &&
        body.steering.aiProvider !== "auto" && body.steering.aiProvider !== "copilot") {
      return NextResponse.json({ success: false, error: "Invalid steering AI provider" }, { status: 400 });
    }
    if (body.steering?.copilotModel !== undefined && !isValidCopilotModel(body.steering.copilotModel)) {
      return NextResponse.json({ success: false, error: "Invalid Copilot model" }, { status: 400 });
    }

    // Merge — keep existing tokens if masked values are sent back
    const merged: AppConfig = {
      ...existing,
      jira: {
        ...existing.jira,
        ...body.jira,
        // Keep existing secret if masked placeholder was sent back
        apiToken:
          body.jira?.apiToken && !body.jira.apiToken.includes("•")
            ? body.jira.apiToken
            : existing.jira.apiToken,
        password:
          body.jira?.password && !body.jira.password.includes("•")
            ? body.jira.password
            : existing.jira.password,
      },
      confluence: {
        ...existing.confluence,
        ...body.confluence,
        apiToken:
          body.confluence?.apiToken && !body.confluence.apiToken.includes("•")
            ? body.confluence.apiToken
            : existing.confluence.apiToken,
        password:
          body.confluence?.password && !body.confluence.password.includes("•")
            ? body.confluence.password
            : existing.confluence.password,
      },
      teams: {
        ...existing.teams,
        ...body.teams,
        defaultWebhookUrl:
          body.teams?.defaultWebhookUrl &&
          !body.teams.defaultWebhookUrl.includes("…")
            ? body.teams.defaultWebhookUrl
            : existing.teams.defaultWebhookUrl,
      },
      alerts: body.alerts || existing.alerts,
      // Azure AI — preserve apiKey if masked placeholder sent back
      azureAi: {
        ...existing.azureAi,
        ...(body.azureAi || {}),
        apiKey:
          body.azureAi?.apiKey && !body.azureAi.apiKey.includes("•")
            ? body.azureAi.apiKey
            : existing.azureAi?.apiKey ?? "",
      },
      // OpenAI — preserve apiKey if masked placeholder sent back
      openAi: {
        ...existing.openAi,
        ...(body.openAi || {}),
        apiKey:
          body.openAi?.apiKey && !body.openAi.apiKey.includes("•")
            ? body.openAi.apiKey
            : existing.openAi?.apiKey ?? "",
      },
      // Steering — simple merge, no secrets
      steering: {
        ...existing.steering,
        ...(body.steering || {}),
      },
    };

    writeConfig(merged);
    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: String(err) },
      { status: 500 }
    );
  }
}
