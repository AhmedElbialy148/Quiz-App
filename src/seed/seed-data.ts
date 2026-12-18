export interface SeedQuiz {
  id: string;
  title: string;
  description: string;
  questions: { text: string; explanation: string; options: string[]; correctIndex: number }[];
}

/** Preloaded quizzes on AI development concepts (R-11). Fixed ids make the seed idempotent. */
export const SEED_QUIZZES: SeedQuiz[] = [
  {
    id: 'seed-quiz-llm-fundamentals',
    title: 'LLM Fundamentals',
    description: 'Core concepts behind large language models: tokens, context windows, sampling and hallucinations.',
    questions: [
      {
        text: 'What is a token in the context of large language models?',
        options: ['A unit of text (word, sub-word or character) the model processes', 'An API key used for authentication', 'A single neuron in the network', 'A complete sentence'],
        correctIndex: 0,
        explanation: 'LLMs split text into tokens, typically sub-word pieces, and both input and output limits are measured in tokens.',
      },
      {
        text: 'What does the context window of a model limit?',
        options: ['The number of API calls per minute', 'The total number of tokens the model can consider in one request (prompt plus output)', 'The size of the training dataset', 'The number of languages it supports'],
        correctIndex: 1,
        explanation: 'The context window is the maximum number of tokens, prompt and completion together, the model can attend to in a single request.',
      },
      {
        text: 'Raising the sampling temperature generally makes model output…',
        options: ['Shorter', 'Faster to generate', 'More random and diverse', 'More factually accurate'],
        correctIndex: 2,
        explanation: 'Temperature scales the probability distribution over next tokens; higher values flatten it, so less likely tokens are picked more often.',
      },
      {
        text: 'What is a "hallucination" in LLM output?',
        options: ['A response in the wrong language', 'A refusal to answer', 'A timeout from the API', 'Fluent, confident output that is factually wrong or unsupported'],
        correctIndex: 3,
        explanation: 'Hallucinations are plausible-sounding statements not grounded in the input or in fact; grounding and verification reduce them.',
      },
      {
        text: 'Which process adapts a pre-trained model to a specific task using additional labelled examples?',
        options: ['Fine-tuning', 'Tokenization', 'Quantization', 'Prompt caching'],
        correctIndex: 0,
        explanation: 'Fine-tuning continues training a pre-trained model on task-specific data so its weights specialise for that task.',
      },
    ],
  },
  {
    id: 'seed-quiz-building-ai-apps',
    title: 'Building AI Applications',
    description: 'Practical patterns for AI-powered software: RAG, embeddings, tool use, evaluation and prompt design.',
    questions: [
      {
        text: 'What is the main purpose of Retrieval-Augmented Generation (RAG)?',
        options: ['To speed up model training', 'To ground answers in relevant external documents retrieved at query time', 'To compress model weights', 'To translate prompts between languages'],
        correctIndex: 1,
        explanation: 'RAG retrieves relevant passages (often via vector search) and puts them in the prompt so the model answers from up-to-date, citable sources.',
      },
      {
        text: 'What are embeddings typically used for in AI applications?',
        options: ['Encrypting user data', 'Rendering images', 'Representing text as vectors so semantically similar items are close together', 'Storing passwords'],
        correctIndex: 2,
        explanation: 'Embeddings map text to dense vectors; cosine similarity between vectors powers semantic search, clustering and retrieval for RAG.',
      },
      {
        text: 'In "tool use" (function calling), what does the model actually do?',
        options: ['Executes code directly on your server', 'Produces a structured request naming a tool and its arguments, which your application executes', 'Downloads plugins from the internet', 'Retrains itself on the tool output'],
        correctIndex: 1,
        explanation: 'The model emits a structured tool call; the application runs the tool and returns the result to the model, keeping execution under your control.',
      },
      {
        text: 'Why should LLM features have an evaluation set?',
        options: ['To measure quality and catch regressions when prompts or models change', 'To reduce API costs to zero', 'Because providers require it for API access', 'To make responses deterministic'],
        correctIndex: 0,
        explanation: 'A fixed set of representative inputs with expected properties lets you compare prompt or model changes objectively instead of by impression.',
      },
      {
        text: 'Which practice best reduces prompt-injection risk when a model reads untrusted content?',
        options: ['Using a higher temperature', 'Putting all instructions in uppercase', 'Treating retrieved content as data, limiting tool permissions and validating outputs', 'Making the prompt longer'],
        correctIndex: 2,
        explanation: 'Untrusted text can contain instructions; separating it as data, least-privilege tools and output validation limit what an injected instruction can do.',
      },
    ],
  },
];
