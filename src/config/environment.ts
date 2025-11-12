import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export const config = {
  // Server Configuration
  port: process.env.PORT || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  
  // GitHub Configuration
  github: {
    token: process.env.GITHUB_TOKEN || '',
    owner: process.env.GITHUB_OWNER || '',
    repo: process.env.GITHUB_REPO || '',
    webhookSecret: process.env.GITHUB_WEBHOOK_SECRET || '',
  },
  
  // Gmail OAuth2 Configuration
  gmail: {
    clientId: process.env.GMAIL_CLIENT_ID || '',
    clientSecret: process.env.GMAIL_CLIENT_SECRET || '',
    refreshToken: process.env.GMAIL_REFRESH_TOKEN || '',
    redirectUri: process.env.GMAIL_REDIRECT_URI || 'http://localhost:3000/auth/callback',
    supportEmail: process.env.SUPPORT_EMAIL || 'support@example.com',
    domain: process.env.DOMAIN || 'example.com',
  },
  
  // Database Configuration
  database: {
    path: process.env.DATABASE_PATH || path.join(__dirname, '../../data/support.db'),
  },
  
  // Agent Configuration
  agent: {
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
    confidenceThreshold: parseFloat(process.env.CONFIDENCE_THRESHOLD || '0.8'),
    autoReplyEnabled: process.env.AUTO_REPLY_ENABLED === 'true',
    humanReviewRequired: process.env.HUMAN_REVIEW_REQUIRED !== 'false',
  },
  
  // Rate Limiting
  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'), // 15 minutes
    max: parseInt(process.env.RATE_LIMIT_MAX || '100'),
  },
  
  // Security
  cors: {
    origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost:3000'],
  },
  
  // Logging
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    filePath: process.env.LOG_FILE_PATH || path.join(__dirname, '../../logs/app.log'),
  },
};

export interface ValidationError {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export function validateConfig(throwOnError = false): ValidationError[] {
  const errors: ValidationError[] = [];
  const isProduction = config.nodeEnv === 'production';

  // Helper function to check if a value is non-empty
  const isNonEmpty = (value: any): boolean => {
    return value !== null && value !== undefined && value !== '';
  };

  // Helper function to validate email format
  const isValidEmail = (email: string): boolean => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  };

  // Helper function to validate URL format
  const isValidUrl = (url: string): boolean => {
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  };

  // Required fields validation
  const requiredFields = [
    { key: 'github.token', name: 'GITHUB_TOKEN' },
    { key: 'github.owner', name: 'GITHUB_OWNER' },
    { key: 'github.repo', name: 'GITHUB_REPO' },
    { key: 'gmail.clientId', name: 'GMAIL_CLIENT_ID' },
    { key: 'gmail.clientSecret', name: 'GMAIL_CLIENT_SECRET' },
    { key: 'gmail.refreshToken', name: 'GMAIL_REFRESH_TOKEN' },
    { key: 'gmail.supportEmail', name: 'SUPPORT_EMAIL' },
  ];

  for (const { key, name } of requiredFields) {
    const keys = key.split('.');
    let value: any = config;
    for (const k of keys) {
      value = value[k];
    }
    if (!isNonEmpty(value)) {
      errors.push({
        field: name,
        message: `Required environment variable ${name} is not set`,
        severity: 'error'
      });
    }
  }

  // GitHub Configuration Validation
  if (isNonEmpty(config.github.token)) {
    if (config.github.token.length < 20) {
      errors.push({
        field: 'GITHUB_TOKEN',
        message: 'GitHub token appears to be invalid (too short)',
        severity: 'error'
      });
    }
    // Check for common test/placeholder tokens
    if (config.github.token.match(/^(test|dummy|placeholder|YOUR_TOKEN)/i)) {
      errors.push({
        field: 'GITHUB_TOKEN',
        message: 'GitHub token appears to be a placeholder value',
        severity: 'error'
      });
    }
  }

  if (isNonEmpty(config.github.owner) && config.github.owner.includes(' ')) {
    errors.push({
      field: 'GITHUB_OWNER',
      message: 'GitHub owner should not contain spaces',
      severity: 'error'
    });
  }

  if (isNonEmpty(config.github.repo) && config.github.repo.includes(' ')) {
    errors.push({
      field: 'GITHUB_REPO',
      message: 'GitHub repo should not contain spaces',
      severity: 'error'
    });
  }

  // Gmail Configuration Validation
  if (isNonEmpty(config.gmail.supportEmail) && !isValidEmail(config.gmail.supportEmail)) {
    errors.push({
      field: 'SUPPORT_EMAIL',
      message: 'Support email is not a valid email address',
      severity: 'error'
    });
  }

  if (isNonEmpty(config.gmail.redirectUri) && !isValidUrl(config.gmail.redirectUri)) {
    errors.push({
      field: 'GMAIL_REDIRECT_URI',
      message: 'Gmail redirect URI is not a valid URL',
      severity: 'error'
    });
  }

  if (config.gmail.supportEmail === 'support@example.com') {
    errors.push({
      field: 'SUPPORT_EMAIL',
      message: 'Support email is using the default example.com domain',
      severity: isProduction ? 'error' : 'warning'
    });
  }

  if (config.gmail.domain === 'example.com') {
    errors.push({
      field: 'DOMAIN',
      message: 'Domain is using the default example.com value',
      severity: isProduction ? 'error' : 'warning'
    });
  }

  // Agent Configuration Validation
  if (config.agent.confidenceThreshold < 0 || config.agent.confidenceThreshold > 1) {
    errors.push({
      field: 'CONFIDENCE_THRESHOLD',
      message: 'Confidence threshold must be between 0 and 1',
      severity: 'error'
    });
  }

  if (config.agent.autoReplyEnabled && !config.agent.humanReviewRequired && isProduction) {
    errors.push({
      field: 'HUMAN_REVIEW_REQUIRED',
      message: 'Auto-reply is enabled without human review in production - this is not recommended',
      severity: 'warning'
    });
  }

  // Security Configuration Validation
  if (!isNonEmpty(config.github.webhookSecret) && isProduction) {
    errors.push({
      field: 'GITHUB_WEBHOOK_SECRET',
      message: 'GitHub webhook secret is not set - webhooks will not be verified',
      severity: 'warning'
    });
  }

  if (config.github.webhookSecret && config.github.webhookSecret.length < 16) {
    errors.push({
      field: 'GITHUB_WEBHOOK_SECRET',
      message: 'GitHub webhook secret should be at least 16 characters long',
      severity: 'warning'
    });
  }

  // Rate Limiting Validation
  if (config.rateLimit.windowMs < 1000) {
    errors.push({
      field: 'RATE_LIMIT_WINDOW_MS',
      message: 'Rate limit window should be at least 1000ms',
      severity: 'warning'
    });
  }

  if (config.rateLimit.max < 1) {
    errors.push({
      field: 'RATE_LIMIT_MAX',
      message: 'Rate limit max should be at least 1',
      severity: 'error'
    });
  }

  // CORS Validation
  if (config.cors.origin.includes('*') && isProduction) {
    errors.push({
      field: 'CORS_ORIGIN',
      message: 'CORS origin allows all domains (*) in production - this is a security risk',
      severity: 'warning'
    });
  }

  // Database path validation
  if (!config.database.path.endsWith('.db')) {
    errors.push({
      field: 'DATABASE_PATH',
      message: 'Database path should end with .db extension',
      severity: 'warning'
    });
  }

  // Port validation
  const port = typeof config.port === 'string' ? parseInt(config.port) : config.port;
  if (isNaN(port) || port < 1 || port > 65535) {
    errors.push({
      field: 'PORT',
      message: 'Port must be a valid number between 1 and 65535',
      severity: 'error'
    });
  }

  // Logging validation
  const validLogLevels = ['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly'];
  if (!validLogLevels.includes(config.logging.level)) {
    errors.push({
      field: 'LOG_LEVEL',
      message: `Log level must be one of: ${validLogLevels.join(', ')}`,
      severity: 'warning'
    });
  }

  // Report validation results
  if (errors.length > 0) {
    const errorCount = errors.filter(e => e.severity === 'error').length;
    const warningCount = errors.filter(e => e.severity === 'warning').length;

    if (throwOnError && errorCount > 0) {
      const errorMessages = errors
        .filter(e => e.severity === 'error')
        .map(e => `  - ${e.field}: ${e.message}`)
        .join('\n');
      throw new Error(`Configuration validation failed with ${errorCount} error(s):\n${errorMessages}`);
    }

    // Log warnings
    if (warningCount > 0 && !throwOnError) {
      const warningMessages = errors
        .filter(e => e.severity === 'warning')
        .map(e => `  - ${e.field}: ${e.message}`)
        .join('\n');
      console.warn(`\n⚠️  Configuration warnings (${warningCount}):\n${warningMessages}\n`);
    }

    // Log errors without throwing
    if (errorCount > 0 && !throwOnError) {
      const errorMessages = errors
        .filter(e => e.severity === 'error')
        .map(e => `  - ${e.field}: ${e.message}`)
        .join('\n');
      console.error(`\n❌ Configuration errors (${errorCount}):\n${errorMessages}\n`);
    }
  } else {
    console.log('✅ Configuration validation passed');
  }

  return errors;
}