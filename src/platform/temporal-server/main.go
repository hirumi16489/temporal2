package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"go.temporal.io/server/common/authorization"
	"go.temporal.io/server/common/config"
	"go.temporal.io/server/temporal"
)

func main() {
	audit := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	if err := run(audit); err != nil {
		audit.Error("Temporal server stopped", "error", err)
		os.Exit(1)
	}
}

func run(audit *slog.Logger) error {
	configPath := flag.String("config", "", "Temporal Server YAML configuration")
	policyPath := flag.String("policy", "", "certificate authorization policy JSON")
	demoDir := flag.String("demo-dir", "", "local demo certificate and data directory")
	listen := flag.String("listen", "127.0.0.1:7443", "local demo gRPC address")
	uiPort := flag.Int("ui-port", 0, "optional local demo UI port")
	flag.Parse()

	if flag.NArg() != 0 || (*configPath == "") == (*demoDir == "") {
		return errors.New("provide either --config or --demo-dir")
	}
	if *policyPath == "" {
		if *demoDir == "" {
			return errors.New("--config requires --policy")
		}
		*policyPath = filepath.Join(*demoDir, "policy.json")
	}
	policy, err := loadPolicy(*policyPath, audit)
	if err != nil {
		return err
	}

	var cfg *config.Config
	var options []temporal.ServerOption
	if *demoDir != "" {
		cfg, options, err = localConfiguration(*demoDir, *listen, policy.namespace)
	} else {
		if *uiPort != 0 {
			return errors.New("--ui-port is available with --demo-dir")
		}
		cfg, err = config.Load(config.WithConfigFile(*configPath))
	}
	if err != nil {
		return err
	}
	frontend := cfg.Global.TLS.Frontend
	if !frontend.Server.RequireClientAuth {
		return errors.New("Temporal frontend must require client certificates")
	}
	for _, override := range frontend.PerHostOverrides {
		if !override.RequireClientAuth {
			return errors.New("Temporal frontend host overrides must require client certificates")
		}
	}
	options = append(options,
		temporal.WithConfig(cfg),
		temporal.ForServices(temporal.DefaultServices),
		temporal.WithAuthorizer(policy),
		temporal.WithClaimMapper(func(*config.Config) authorization.ClaimMapper { return policy }),
	)
	service, err := temporal.NewServer(options...)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := service.Start(); err != nil {
		return err
	}
	defer service.Stop()
	audit.Info("Temporal mTLS authorization ready", "namespace", policy.namespace)

	if *uiPort != 0 {
		return serveDemoUI(ctx, *demoDir, cfg.PublicClient.HostPort, *uiPort)
	}
	<-ctx.Done()
	return nil
}
