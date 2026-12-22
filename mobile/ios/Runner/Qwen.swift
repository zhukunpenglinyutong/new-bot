#if NEW_BOT_OFFLINE
import Foundation
import NewBotLlama

actor LocalGenerator {
  enum Failure: Error {
    case unavailable
    case tooLong
  }

  private static let model = Bundle.main.url(forResource: "Qwen", withExtension: "gguf")
  static var available: Bool { model != nil }

  static func database(_ path: String) -> Any {
    ["path": path, "model": "qwen2.5-0.5b-instruct"]
  }

  init() {
    llama_log_set({ _, _, _ in }, nil)
    llama_backend_init()
  }

  private struct Prompt: Decodable {
    let name: String
    let task: String
    let duty: String
    let memory: String
    let history: [[String: String]]
    let message: String

    func formatted(keeping count: Int) -> String {
      func turn(_ role: String, _ text: String) -> String {
        let safe = text.replacingOccurrences(of: "<|", with: "< |")
        return "<|im_start|>\(role)\n\(safe)<|im_end|>\n"
      }
      let instructions = [task, "Use the user's language. Answer in text only.", name, duty, memory]
      var text = turn("system", instructions.filter { !$0.isEmpty }.joined(separator: "\n"))
      for item in history.suffix(count) {
        if let user = item["user"] { text += turn("user", user) }
        if let assistant = item["assistant"] { text += turn("assistant", assistant) }
      }
      return text + turn("user", message) + "<|im_start|>assistant\n"
    }
  }

  func respond(_ input: String, send: @MainActor (String) -> Void) async throws {
    let request = try JSONDecoder().decode(Prompt.self, from: Data(input.utf8))
    try Task.checkCancellation()
    var params = llama_model_default_params()
    params.n_gpu_layers = 0
    guard let url = Self.model,
          let model = llama_model_load_from_file(url.path, params) else { throw Failure.unavailable }
    defer { llama_model_free(model) }
    try Task.checkCancellation()
    let vocabulary = llama_model_get_vocab(model)
    let capacity = 4096
    let limit = 640
    var tokens = [llama_token](repeating: 0, count: capacity - limit)
    let size = Int32(tokens.count)
    var count: Int32 = 0
    for keep in stride(from: request.history.count, through: 0, by: -2) {
      let prompt = request.formatted(keeping: keep)
      count = llama_tokenize(vocabulary, prompt, Int32(prompt.utf8.count), &tokens, size, false, true)
      if count > 0 { break }
    }
    guard count > 0 else { throw Failure.tooLong }
    var settings = llama_context_default_params()
    settings.n_ctx = UInt32(capacity)
    settings.n_batch = 256
    settings.n_ubatch = 256
    settings.n_threads = 3
    settings.n_threads_batch = 3
    guard let context = llama_init_from_model(model, settings) else { throw Failure.unavailable }
    defer { llama_free(context) }
    guard let batch = llama_batch_ext_init(context) else { throw Failure.unavailable }
    defer { llama_batch_ext_free(batch) }
    guard let sampler = llama_sampler_init_greedy() else { throw Failure.unavailable }
    defer { llama_sampler_free(sampler) }

    var position: llama_pos = 0
    func evaluate(_ input: ArraySlice<llama_token>, output: Bool) throws {
      try Task.checkCancellation()
      llama_batch_ext_clear(batch)
      for token in input {
        let index = llama_batch_ext_add_token(batch, 0, token)
        guard index >= 0, llama_batch_ext_set_pos(batch, index, &position) else { throw Failure.unavailable }
        position += 1
      }
      if output && !llama_batch_ext_set_output_logits(batch, Int32(input.count - 1), true) {
        throw Failure.unavailable
      }
      guard llama_process(context, LLAMA_PROCESS_TYPE_DECODE, batch) == 0 else { throw Failure.unavailable }
    }
    let end = Int(count)
    for start in stride(from: 0, to: end, by: Int(settings.n_batch)) {
      let next = min(start + Int(settings.n_batch), end)
      try evaluate(tokens[start..<next], output: next == end)
    }
    var answer = ""
    var pending = Data()
    var piece = [CChar](repeating: 0, count: 1024)
    for _ in 0..<limit {
      try Task.checkCancellation()
      let token = llama_sampler_sample(sampler, context, -1)
      if llama_vocab_is_eog(vocabulary, token) { break }
      let length = llama_token_to_piece(vocabulary, token, &piece, 1024, 0, false)
      guard length >= 0 else { throw Failure.unavailable }
      pending.append(contentsOf: piece.prefix(Int(length)).map { UInt8(bitPattern: $0) })
      if let text = String(data: pending, encoding: .utf8) {
        pending.removeAll(keepingCapacity: true)
        answer += text
        guard answer.utf16.count <= 32000 else { throw Failure.unavailable }
        await send(answer)
      }
      try evaluate([token], output: true)
    }
    guard !answer.isEmpty else { throw Failure.unavailable }
  }
}
#endif
