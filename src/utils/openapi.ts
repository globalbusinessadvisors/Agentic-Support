/**
 * OpenAPI/Swagger documentation
 */

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Agentic Support API',
    version: '1.0.0',
    description: 'Intelligent email-to-GitHub support automation platform with AI-powered agent triage',
    contact: {
      name: 'API Support',
      email: 'support@example.com'
    },
    license: {
      name: 'MIT',
      url: 'https://opensource.org/licenses/MIT'
    }
  },
  servers: [
    {
      url: 'http://localhost:3000',
      description: 'Development server'
    },
    {
      url: 'https://api.example.com',
      description: 'Production server'
    }
  ],
  tags: [
    {
      name: 'Support',
      description: 'Support ticket operations'
    },
    {
      name: 'Admin',
      description: 'Administrative operations'
    },
    {
      name: 'Webhooks',
      description: 'Webhook endpoints'
    },
    {
      name: 'Email',
      description: 'Email polling operations'
    },
    {
      name: 'Health',
      description: 'Health check and monitoring'
    },
    {
      name: 'Metrics',
      description: 'Application metrics'
    }
  ],
  paths: {
    '/api/support/create': {
      post: {
        tags: ['Support'],
        summary: 'Create a new support ticket',
        description: 'Submit a support request that will be converted to a GitHub issue',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'subject', 'message'],
                properties: {
                  email: {
                    type: 'string',
                    format: 'email',
                    description: 'Email address of the requester',
                    example: 'user@example.com'
                  },
                  subject: {
                    type: 'string',
                    description: 'Subject line of the support request',
                    example: 'Unable to login to dashboard'
                  },
                  message: {
                    type: 'string',
                    description: 'Detailed description of the issue',
                    example: 'I am getting a 500 error when trying to access the dashboard...'
                  },
                  name: {
                    type: 'string',
                    description: 'Name of the requester (optional)',
                    example: 'John Doe'
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: 'Support ticket created successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    issueNumber: { type: 'number', example: 123 },
                    issueUrl: { type: 'string', example: 'https://github.com/owner/repo/issues/123' },
                    threadId: { type: 'string', example: 'abc-123-def-456' }
                  }
                }
              }
            }
          },
          400: {
            description: 'Invalid request',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Error'
                }
              }
            }
          },
          500: {
            description: 'Server error',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/Error'
                }
              }
            }
          }
        }
      }
    },
    '/api/admin/pending-actions': {
      get: {
        tags: ['Admin'],
        summary: 'Get pending agent actions',
        description: 'Retrieve all agent actions that require human review',
        responses: {
          200: {
            description: 'List of pending actions',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    $ref: '#/components/schemas/AgentAction'
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/admin/approve-action/:id': {
      post: {
        tags: ['Admin'],
        summary: 'Approve or reject an agent action',
        description: 'Review and approve/reject an agent-suggested action',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: {
              type: 'string'
            },
            description: 'Action ID'
          }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['approved'],
                properties: {
                  approved: {
                    type: 'boolean',
                    description: 'Whether to approve the action'
                  }
                }
              }
            }
          }
        },
        responses: {
          200: {
            description: 'Action processed successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    approved: { type: 'boolean' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/webhooks/github': {
      post: {
        tags: ['Webhooks'],
        summary: 'GitHub webhook endpoint',
        description: 'Receive GitHub webhook events for issue comments',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object'
              }
            }
          }
        },
        responses: {
          200: {
            description: 'Webhook processed successfully'
          },
          401: {
            description: 'Invalid webhook signature'
          }
        }
      }
    },
    '/api/email/check': {
      post: {
        tags: ['Email'],
        summary: 'Manually trigger email check',
        description: 'Check for new emails immediately',
        responses: {
          200: {
            description: 'Email check completed',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    processedCount: { type: 'number' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/email/status': {
      get: {
        tags: ['Email'],
        summary: 'Get email polling status',
        description: 'Check if email polling is active',
        responses: {
          200: {
            description: 'Email polling status',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    active: { type: 'boolean' },
                    lastCheck: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Health check endpoint',
        description: 'Check the health status of all system components',
        responses: {
          200: {
            description: 'System health status',
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/HealthCheck'
                }
              }
            }
          }
        }
      }
    },
    '/api/metrics': {
      get: {
        tags: ['Metrics'],
        summary: 'Application metrics',
        description: 'Get current application metrics',
        responses: {
          200: {
            description: 'Application metrics',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  additionalProperties: true
                }
              }
            }
          }
        }
      }
    },
    '/api/readiness': {
      get: {
        tags: ['Health'],
        summary: 'Readiness probe',
        description: 'Kubernetes/Docker readiness probe endpoint',
        responses: {
          200: {
            description: 'Service is ready',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    ready: { type: 'boolean' }
                  }
                }
              }
            }
          },
          503: {
            description: 'Service is not ready'
          }
        }
      }
    },
    '/api/liveness': {
      get: {
        tags: ['Health'],
        summary: 'Liveness probe',
        description: 'Kubernetes/Docker liveness probe endpoint',
        responses: {
          200: {
            description: 'Service is alive',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    alive: { type: 'boolean' }
                  }
                }
              }
            }
          }
        }
      }
    }
  },
  components: {
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'string',
            description: 'Error message'
          }
        }
      },
      AgentAction: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          issueNumber: { type: 'number' },
          actionType: {
            type: 'string',
            enum: ['triage', 'summarize', 'intent_detection', 'auto_reply', 'escalation']
          },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
          decision: { type: 'string' },
          reasoning: { type: 'string' },
          humanApproved: { type: 'boolean', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
          metadata: { type: 'object', nullable: true }
        }
      },
      HealthCheck: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['healthy', 'degraded', 'unhealthy']
          },
          timestamp: { type: 'string', format: 'date-time' },
          uptime: { type: 'number', description: 'Uptime in seconds' },
          version: { type: 'string' },
          environment: { type: 'string' },
          checks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                status: { type: 'string', enum: ['pass', 'warn', 'fail'] },
                message: { type: 'string' },
                responseTime: { type: 'number' },
                details: { type: 'object' }
              }
            }
          }
        }
      }
    }
  }
};
