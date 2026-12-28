package projectscan

// Style says how a tool's versioned formulae are named.
type style int

const (
	// styleNone has one formula (go, rust), so a version can only be met or not.
	styleNone style = iota
	// styleMajor has node@22, postgresql@16, openjdk@21.
	styleMajor
	// styleMinor has python@3.12, ruby@3.3, php@8.3.
	styleMinor
)

// toolInfo is what mead knows about a tool a project can ask for.
type toolInfo struct {
	// formula is the unversioned Homebrew formula.
	formula string
	style   style
	// command is the program to look for on the PATH, when it isn't the tool's name.
	command string
	// managers are the version managers that can supply it.
	managers []string
}

var catalog = map[string]toolInfo{
	"node":          {formula: "node", style: styleMajor, managers: []string{"nvm", "fnm", "volta", "nodenv", "asdf", "mise"}},
	"python":        {formula: "python", style: styleMinor, command: "python3", managers: []string{"pyenv", "asdf", "mise", "uv"}},
	"ruby":          {formula: "ruby", style: styleMinor, managers: []string{"rbenv", "rvm", "chruby", "asdf", "mise"}},
	"go":            {formula: "go", managers: []string{"asdf", "mise", "gvm"}},
	"rust":          {formula: "rust", command: "rustc", managers: []string{"rustup", "asdf", "mise"}},
	"java":          {formula: "openjdk", style: styleMajor, command: "java", managers: []string{"sdkman", "jenv", "asdf", "mise"}},
	"php":           {formula: "php", style: styleMinor, managers: []string{"asdf", "mise"}},
	"postgresql":    {formula: "postgresql", style: styleMajor, command: "psql", managers: []string{"asdf", "mise"}},
	"mysql":         {formula: "mysql", style: styleMinor, managers: []string{}},
	"mariadb":       {formula: "mariadb", managers: []string{}},
	"redis":         {formula: "redis", command: "redis-server", managers: []string{"asdf", "mise"}},
	"nginx":         {formula: "nginx", managers: []string{}},
	"pnpm":          {formula: "pnpm", managers: []string{"volta", "asdf", "mise"}},
	"yarn":          {formula: "yarn", managers: []string{"volta", "asdf", "mise"}},
	"bun":           {formula: "bun", managers: []string{"asdf", "mise"}},
	"deno":          {formula: "deno", managers: []string{"asdf", "mise"}},
	"uv":            {formula: "uv", managers: []string{"asdf", "mise"}},
	"poetry":        {formula: "poetry", managers: []string{"asdf", "mise"}},
	"pipenv":        {formula: "pipenv", managers: []string{}},
	"terraform":     {formula: "terraform", managers: []string{"asdf", "mise", "tfenv"}},
	"kubectl":       {formula: "kubernetes-cli", command: "kubectl", managers: []string{"asdf", "mise"}},
	"helm":          {formula: "helm", managers: []string{"asdf", "mise"}},
	"cmake":         {formula: "cmake", managers: []string{}},
	"protobuf":      {formula: "protobuf", command: "protoc", managers: []string{}},
	"jq":            {formula: "jq", managers: []string{}},
	"yq":            {formula: "yq", managers: []string{}},
	"wget":          {formula: "wget", managers: []string{}},
	"ffmpeg":        {formula: "ffmpeg", managers: []string{}},
	"gh":            {formula: "gh", managers: []string{}},
	"shellcheck":    {formula: "shellcheck", managers: []string{}},
	"libpq":         {formula: "libpq", command: "pg_config", managers: []string{}},
	"mysql-client":  {formula: "mysql-client", command: "mysql", managers: []string{}},
	"golangci-lint": {formula: "golangci-lint", managers: []string{}},
	"sqlite":        {formula: "sqlite", command: "sqlite3", managers: []string{}},
}

// toolAliases are the names other tools use, as .tool-versions and Docker do.
var toolAliases = map[string]string{
	"nodejs": "node", "golang": "go", "postgres": "postgresql", "postgresql": "postgresql",
	"openjdk": "java", "eclipse-temurin": "java", "temurin": "java", "kubectl": "kubectl",
	"redis": "redis", "mysql": "mysql", "mariadb": "mariadb", "nginx": "nginx", "php": "php",
	"python": "python", "ruby": "ruby", "rust": "rust", "node": "node", "go": "go", "java": "java",
	"terraform": "terraform", "helm": "helm", "pnpm": "pnpm", "yarn": "yarn", "bun": "bun",
	"deno": "deno", "uv": "uv", "poetry": "poetry", "jq": "jq", "yq": "yq", "cmake": "cmake",
	"protoc": "protobuf", "shellcheck": "shellcheck",
}

// tool maps a name from a manifest to a tool in the catalog, or "".
func tool(name string) string {
	t, ok := toolAliases[name]
	if !ok {
		return ""
	}
	return t
}

// commandTools are programs a Makefile or script calls that Homebrew provides.
var commandTools = map[string]string{
	"jq": "jq", "yq": "yq", "wget": "wget", "protoc": "protobuf", "cmake": "cmake",
	"ffmpeg": "ffmpeg", "shellcheck": "shellcheck", "terraform": "terraform", "helm": "helm",
	"kubectl": "kubectl", "psql": "postgresql", "redis-cli": "redis", "gh": "gh", "pnpm": "pnpm",
	"yarn": "yarn", "bun": "bun", "deno": "deno", "uv": "uv", "poetry": "poetry", "golangci-lint": "golangci-lint",
	"sqlite3": "sqlite",
}

// packageTools are libraries a language's package needs a system library for.
var gemTools = map[string]string{"pg": "libpq", "mysql2": "mysql-client"}
var pyTools = map[string]string{"psycopg2": "libpq", "mysqlclient": "mysql-client"}

// managerForFile is the version manager a file belongs to, when it names one.
var managerForFile = map[string]string{
	".tool-versions": "asdf", "mise.toml": "mise", ".mise.toml": "mise",
	".nvmrc": "nvm", ".node-version": "fnm", ".python-version": "pyenv", ".ruby-version": "rbenv",
	"rust-toolchain": "rustup", "rust-toolchain.toml": "rustup",
}

// managerCommands is what to run in the project's folder to get what its
// version file says.
var managerCommands = map[string]string{
	"asdf": "asdf install", "mise": "mise install", "nvm": "nvm install", "fnm": "fnm install",
	"volta": "volta install node", "nodenv": "nodenv install", "pyenv": "pyenv install",
	"rbenv": "rbenv install", "rvm": "rvm install", "chruby": "ruby-install", "rustup": "rustup show",
	"sdkman": "sdk env install", "jenv": "jenv add", "uv": "uv python install", "tfenv": "tfenv install",
	"gvm": "gvm install",
}
