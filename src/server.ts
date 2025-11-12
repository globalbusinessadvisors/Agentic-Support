import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import winston from 'winston';
import { config, validateConfig } from './config/environment';
import supportRoutes from './routes/support.routes';
import emailPollingRoutes from './routes/email-polling.routes';
import { GmailService } from './services/gmail.service';
import { Database } from './database/schema';
import QuDAGSwarmOrchestrator from './agents/qudag-integration';
import { metrics, startMetricsCollection } from './utils/metrics';
import { healthCheck } from './utils/health-check';
import { openApiSpec } from './utils/openapi';
import { DatabaseBackupManager, BackupScheduler } from './utils/database-backup';
import path from 'path';

// Initialize logger
const logger = winston.createLogger({
  level: config.logging.level,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    }),
    new winston.transports.File({ 
      filename: config.logging.filePath,
      maxsize: 5242880, // 5MB
      maxFiles: 5
    })
  ]
});

// Initialize services
let gmailService: GmailService;
let db: Database;
let qdagOrchestrator: QuDAGSwarmOrchestrator;
let backupManager: DatabaseBackupManager;
let backupScheduler: BackupScheduler;
let metricsInterval: ReturnType<typeof setInterval>;

async function initializeServices() {
  try {
    logger.info('Starting Agentic Support Platform...');
    logger.info(`Environment: ${config.nodeEnv}`);
    logger.info(`Node version: ${process.version}`);

    // Validate configuration with detailed error reporting
    logger.info('Validating configuration...');
    const validationErrors = validateConfig(config.nodeEnv === 'production');
    if (validationErrors.filter(e => e.severity === 'error').length > 0) {
      throw new Error('Configuration validation failed');
    }

    // Initialize database
    logger.info('Initializing database...');
    db = new Database();
    logger.info('Database initialized successfully');

    // Initialize backup system
    const backupDir = path.join(__dirname, '../backups');
    backupManager = new DatabaseBackupManager(backupDir);
    backupScheduler = new BackupScheduler(backupManager, db.db, config.database.path);

    // Start automatic backups (every 6 hours)
    backupScheduler.start(6 * 60 * 60 * 1000, {
      compress: true,
      includeTimestamp: true,
      retention: 7 // Keep last 7 backups
    });
    logger.info('Backup scheduler initialized (6-hour interval, 7-day retention)');

    // Start metrics collection
    metricsInterval = startMetricsCollection(60000); // Every minute
    logger.info('Metrics collection started');
    
    // Initialize Gmail service
    gmailService = new GmailService();
    await gmailService.initializeImap();
    logger.info('Gmail service initialized');
    
    // Initialize QuDAG Swarm Orchestrator
    qdagOrchestrator = new QuDAGSwarmOrchestrator({
      maxAgents: 10,
      consensusThreshold: config.agent.confidenceThreshold,
      quantumResistant: false, // Set to true if QuDAG binary is available
      darkAddressing: false,    // Set to true for production
      onionRouting: false       // Set to true for enhanced privacy
    });
    
    // Only initialize QuDAG if binary is available
    try {
      await qdagOrchestrator.initialize();
      logger.info('QuDAG Swarm Orchestrator initialized');
    } catch (error) {
      logger.warn('QuDAG binary not available, running in limited mode');
    }
    
    // Start email polling
    startEmailPolling();
    
  } catch (error) {
    logger.error('Failed to initialize services:', error);
    throw error;
  }
}

// Email polling function
async function startEmailPolling() {
  logger.info('Starting email polling service');
  
  // Poll for new emails every 30 seconds
  setInterval(async () => {
    try {
      const messages = await gmailService.fetchUnreadMessages();
      
      for (const message of messages) {
        await processIncomingEmail(message);
      }
      
      if (messages.length > 0) {
        logger.info(`Processed ${messages.length} new emails`);
      }
    } catch (error) {
      logger.error('Error polling emails:', error);
    }
  }, 30000); // 30 seconds
  
  // Also set up real-time IMAP idle listening
  gmailService.watchInbox(async (message) => {
    logger.info('New email received via IMAP IDLE');
    await processIncomingEmail(message);
  });
}

// Process incoming email
async function processIncomingEmail(message: any) {
  try {
    // Check if this is a reply to an existing issue
    const issueNumber = gmailService.extractIssueNumberFromAlias(message.to);
    
    if (issueNumber) {
      // This is a reply to an existing issue
      await handleEmailReply(message, issueNumber);
    } else {
      // This is a new support request
      await createNewSupportTicket(message);
    }
  } catch (error) {
    logger.error('Error processing email:', error);
  }
}

// Handle email reply to existing issue
async function handleEmailReply(message: any, issueNumber: number) {
  const { GitHubService } = require('./services/github.service');
  const githubService = new GitHubService();
  
  // Check for duplicate
  const existing = db.getEmailByMessageId(message.messageId);
  if (existing) {
    logger.info(`Duplicate email detected: ${message.messageId}`);
    return;
  }
  
  // Store email in database
  db.insertEmailMessage({
    messageId: message.messageId,
    threadId: message.threadId,
    inReplyTo: message.inReplyTo,
    references: message.references,
    from: message.from,
    to: message.to,
    subject: message.subject,
    body: message.body,
    htmlBody: message.htmlBody,
    githubIssueNumber: issueNumber,
    direction: 'inbound',
    status: 'pending'
  });
  
  // Add as GitHub comment
  const comment = githubService.formatEmailReplyAsComment(
    message.from,
    message.subject,
    message.body,
    new Date(message.date)
  );
  
  await githubService.addComment(issueNumber, comment);
  
  // Update email status
  db.updateEmailStatus(message.messageId, 'processed');
  
  logger.info(`Added email reply to issue #${issueNumber}`);
}

// Create new support ticket from email
async function createNewSupportTicket(message: any) {
  const { GitHubService } = require('./services/github.service');
  const githubService = new GitHubService();
  
  // Check for duplicate
  const existing = db.getEmailByMessageId(message.messageId);
  if (existing) {
    logger.info(`Duplicate email detected: ${message.messageId}`);
    return;
  }
  
  // Create GitHub issue
  const issueBody = `
**From:** ${message.from}
**Date:** ${new Date(message.date).toISOString()}
**Via:** Email

---

${message.body}

---
*This issue was created from an email sent to ${message.to}*
  `;
  
  const issue = await githubService.createIssue(
    message.subject,
    issueBody,
    ['support', 'email']
  );
  
  // Create database mappings
  const threadId = message.threadId || message.messageId;
  const mapping = db.createIssueMapping(issue.number, threadId);
  
  // Store email in database
  db.insertEmailMessage({
    messageId: message.messageId,
    threadId,
    from: message.from,
    to: message.to,
    subject: message.subject,
    body: message.body,
    htmlBody: message.htmlBody,
    githubIssueNumber: issue.number,
    direction: 'inbound',
    status: 'processed'
  });
  
  // Process with QuDAG orchestrator
  const qdagResult = await qdagOrchestrator.processRequest({
    id: message.messageId,
    subject: message.subject,
    body: message.body,
    from: message.from,
    issueNumber: issue.number
  });
  
  // Add QuDAG analysis as GitHub comment
  const analysisComment = `## 🤖 QuDAG Swarm Analysis

**Consensus Level:** ${(qdagResult.consensus * 100).toFixed(1)}%
**Recommendation:** ${qdagResult.recommendation}

### Decision Graph
- Total Nodes: ${qdagResult.graph.nodes.size}
- Execution Steps: ${qdagResult.graph.executionOrder.length}

### Key Decisions
${qdagResult.decisions.slice(0, 3).map((d: any) => 
  `- ${d.answer || d.summary || d.decision} (Confidence: ${((d.confidence || 0) * 100).toFixed(1)}%)`
).join('\n')}

${qdagResult.consensus < config.agent.confidenceThreshold ? 
  '⚠️ Low consensus - human review recommended' : 
  '✅ High consensus - automated handling approved'}`;
  
  await githubService.addComment(issue.number, analysisComment);
  
  // Send confirmation email
  await gmailService.sendConfirmationEmail(
    issue.number,
    message.from,
    message.subject
  );
  
  logger.info(`Created issue #${issue.number} from email`);
}

// Initialize Express app
const app = express();

// Middleware
app.use(helmet());
app.use(cors(config.cors));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiting
const limiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  message: 'Too many requests from this IP, please try again later.'
});
app.use('/api/', limiter);

// Metrics middleware - track all requests
app.use((req, res, next) => {
  const start = Date.now();
  metrics.activeRequests.inc();

  res.on('finish', () => {
    const duration = Date.now() - start;
    metrics.httpRequestsTotal.inc({ method: req.method, path: req.path, status: res.statusCode.toString() });
    metrics.httpRequestDuration.observe(duration, { method: req.method, path: req.path });
    metrics.activeRequests.dec();

    if (res.statusCode >= 400) {
      metrics.httpRequestErrors.inc({ method: req.method, path: req.path, status: res.statusCode.toString() });
    }
  });

  next();
});

// Routes
app.use('/api', supportRoutes);
app.use('/api', emailPollingRoutes);

// Enhanced health check endpoint
app.get('/api/health', async (req, res) => {
  try {
    const health = await healthCheck.checkHealth();
    const statusCode = health.status === 'healthy' ? 200 : health.status === 'degraded' ? 200 : 503;
    res.status(statusCode).json(health);
  } catch (error: any) {
    logger.error('Health check failed:', error);
    res.status(503).json({
      status: 'unhealthy',
      timestamp: new Date(),
      error: error.message
    });
  }
});

// Readiness probe (Kubernetes/Docker)
app.get('/api/readiness', async (req, res) => {
  const ready = await healthCheck.checkReadiness();
  if (ready) {
    res.status(200).json({ ready: true });
  } else {
    res.status(503).json({ ready: false });
  }
});

// Liveness probe (Kubernetes/Docker)
app.get('/api/liveness', async (req, res) => {
  const alive = await healthCheck.checkLiveness();
  res.status(alive ? 200 : 503).json({ alive });
});

// Metrics endpoint
app.get('/api/metrics', (req, res) => {
  try {
    const allMetrics = metrics.getAll();
    res.json(allMetrics);
  } catch (error: any) {
    logger.error('Metrics endpoint error:', error);
    res.status(500).json({ error: 'Failed to retrieve metrics' });
  }
});

// OpenAPI/Swagger documentation
app.get('/api/docs', (req, res) => {
  res.json(openApiSpec);
});

// Swagger UI (simple HTML rendering)
app.get('/api/docs/ui', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Agentic Support API Documentation</title>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">
    </head>
    <body>
      <div id="swagger-ui"></div>
      <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
      <script>
        SwaggerUIBundle({
          url: '/api/docs',
          dom_id: '#swagger-ui',
          deepLinking: true,
          presets: [
            SwaggerUIBundle.presets.apis,
            SwaggerUIBundle.SwaggerUIStandalonePreset
          ]
        })
      </script>
    </body>
    </html>
  `);
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'Agentic Support Platform',
    version: '1.0.0',
    status: 'operational',
    endpoints: {
      health: '/api/health',
      metrics: '/api/metrics',
      documentation: '/api/docs/ui',
      api: '/api'
    }
  });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  logger.error('Unhandled error:', err);
  res.status(err.status || 500).json({
    error: config.nodeEnv === 'production' ? 'Internal server error' : err.message
  });
});

// Graceful shutdown
const shutdown = async (signal: string) => {
  logger.info(`${signal} received, shutting down gracefully`);

  try {
    // Stop metrics collection
    if (metricsInterval) {
      clearInterval(metricsInterval);
      logger.info('Metrics collection stopped');
    }

    // Stop backup scheduler
    if (backupScheduler) {
      backupScheduler.stop();
      logger.info('Backup scheduler stopped');
    }

    // Create final backup
    if (backupManager && db) {
      logger.info('Creating final backup...');
      const backup = await backupManager.backup(db.db, config.database.path, {
        compress: true,
        includeTimestamp: true
      });
      logger.info(`Final backup created: ${backup.filename}`);
    }

    // Disconnect Gmail service
    if (gmailService) {
      await gmailService.disconnect();
      logger.info('Gmail service disconnected');
    }

    // Shutdown QuDAG orchestrator
    if (qdagOrchestrator) {
      await qdagOrchestrator.shutdown();
      logger.info('QuDAG orchestrator shutdown');
    }

    // Close database
    if (db) {
      db.close();
      logger.info('Database connection closed');
    }

    logger.info('Graceful shutdown completed');
    process.exit(0);
  } catch (error: any) {
    logger.error('Error during shutdown:', error);
    process.exit(1);
  }
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Start server
async function startServer() {
  try {
    await initializeServices();
    
    const server = app.listen(config.port, () => {
      logger.info(`🚀 Support system server running on port ${config.port}`);
      logger.info(`📧 Email: ${config.gmail.supportEmail}`);
      logger.info(`🐙 GitHub: ${config.github.owner}/${config.github.repo}`);
      logger.info(`🤖 Auto-reply: ${config.agent.autoReplyEnabled ? 'Enabled' : 'Disabled'}`);
      logger.info(`👤 Human review: ${config.agent.humanReviewRequired ? 'Required' : 'Optional'}`);
      logger.info(`🎯 Confidence threshold: ${(config.agent.confidenceThreshold * 100).toFixed(0)}%`);
    });
    
    // Handle server errors
    server.on('error', (error) => {
      logger.error('Server error:', error);
      process.exit(1);
    });
    
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Export for testing
export { app, startServer };

// Start server if this is the main module
if (require.main === module) {
  startServer();
}