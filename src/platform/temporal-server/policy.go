package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"slices"
	"strings"

	commonpb "go.temporal.io/api/common/v1"
	"go.temporal.io/api/workflowservice/v1"
	"go.temporal.io/server/common/authorization"
)

const workflowService = "/temporal.api.workflowservice.v1.WorkflowService/"

type clientPolicy struct {
	ID                      string   `json:"id"`
	CertificateFingerprints []string `json:"certificateFingerprints"`
	WorkflowTypes           []string `json:"workflowTypes"`
	WorkflowIDPrefix        string   `json:"workflowIdPrefix"`
}

type policyFile struct {
	Namespace          string            `json:"namespace"`
	WorkflowTaskQueue  string            `json:"workflowTaskQueue,omitempty"`
	WorkflowTaskQueues map[string]string `json:"workflowTaskQueues,omitempty"`
	Clients            []clientPolicy    `json:"clients"`
	WorkerCertificates []string          `json:"workerCertificateFingerprints"`
	ReaderCertificates []string          `json:"readerCertificateFingerprints,omitempty"`
	SystemCertificates []string          `json:"systemCertificateFingerprints,omitempty"`
}

type principal struct {
	id     string
	role   string
	client clientPolicy
}

type certificatePolicy struct {
	namespace string
	queues    map[string]string
	pins      map[string]principal
	audit     *slog.Logger
}

func loadPolicy(path string, audit *slog.Logger) (*certificatePolicy, error) {
	data, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer data.Close()

	var file policyFile
	decoder := json.NewDecoder(data)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&file); err != nil {
		return nil, fmt.Errorf("read authorization policy: %w", err)
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("authorization policy must contain one JSON object")
	}
	return compilePolicy(file, audit)
}

func compilePolicy(file policyFile, audit *slog.Logger) (*certificatePolicy, error) {
	if strings.TrimSpace(file.Namespace) == "" || len(file.Clients) == 0 {
		return nil, errors.New("policy requires a namespace and at least one client")
	}
	if file.WorkflowTaskQueue != "" && file.WorkflowTaskQueues != nil {
		return nil, errors.New("use one workflow task queue configuration")
	}

	policy := &certificatePolicy{
		namespace: file.Namespace,
		queues:    make(map[string]string),
		pins:      make(map[string]principal),
		audit:     audit,
	}
	assignPins := func(identity principal, pins []string) error {
		for _, raw := range pins {
			pin := strings.ToUpper(strings.ReplaceAll(raw, ":", ""))
			if decoded, err := hex.DecodeString(pin); err != nil || len(decoded) != sha256.Size {
				return fmt.Errorf("%s has an invalid SHA-256 certificate fingerprint", identity.id)
			}
			if _, exists := policy.pins[pin]; exists {
				return errors.New("certificate fingerprints must belong to exactly one principal")
			}
			policy.pins[pin] = identity
		}
		return nil
	}
	ids := map[string]bool{"workflow-worker": true, "workflow-reader": true, "temporal-system": true}
	var prefixes []string
	for _, client := range file.Clients {
		if strings.TrimSpace(client.ID) == "" || ids[client.ID] || len(client.CertificateFingerprints) == 0 {
			return nil, fmt.Errorf("client %q must have a unique identity and at least one certificate", client.ID)
		}
		ids[client.ID] = true
		if strings.TrimSpace(client.WorkflowIDPrefix) == "" || len(client.WorkflowTypes) == 0 {
			return nil, fmt.Errorf("client %s requires an execution ID prefix and allowed workflow types", client.ID)
		}
		for _, prefix := range prefixes {
			if strings.HasPrefix(prefix, client.WorkflowIDPrefix) || strings.HasPrefix(client.WorkflowIDPrefix, prefix) {
				return nil, errors.New("client workflow ID prefixes must be disjoint")
			}
		}
		prefixes = append(prefixes, client.WorkflowIDPrefix)
		for _, kind := range client.WorkflowTypes {
			queue := file.WorkflowTaskQueue
			if file.WorkflowTaskQueues != nil {
				queue = file.WorkflowTaskQueues[kind]
			}
			if strings.TrimSpace(kind) == "" || strings.TrimSpace(queue) == "" {
				return nil, fmt.Errorf("workflow type %q requires a task queue", kind)
			}
			policy.queues[kind] = queue
		}
		if err := assignPins(principal{id: client.ID, role: "client", client: client}, client.CertificateFingerprints); err != nil {
			return nil, err
		}
	}
	if len(file.WorkerCertificates) == 0 {
		return nil, errors.New("policy requires at least one worker certificate fingerprint")
	}
	for _, binding := range []struct {
		id, role string
		pins     []string
	}{
		{"workflow-worker", "worker", file.WorkerCertificates},
		{"workflow-reader", "reader", file.ReaderCertificates},
		{"temporal-system", "system", file.SystemCertificates},
	} {
		if err := assignPins(principal{id: binding.id, role: binding.role}, binding.pins); err != nil {
			return nil, err
		}
	}
	return policy, nil
}

func (p *certificatePolicy) GetClaims(info *authorization.AuthInfo) (*authorization.Claims, error) {
	if info == nil || info.TLSConnection == nil {
		return nil, nil
	}
	state := info.TLSConnection.State
	if len(state.PeerCertificates) == 0 || len(state.VerifiedChains) == 0 || len(state.VerifiedChains[0]) == 0 ||
		!bytes.Equal(state.PeerCertificates[0].Raw, state.VerifiedChains[0][0].Raw) {
		return nil, nil
	}
	digest := sha256.Sum256(state.PeerCertificates[0].Raw)
	identity, known := p.pins[strings.ToUpper(hex.EncodeToString(digest[:]))]
	if !known {
		return nil, nil
	}
	return &authorization.Claims{Subject: identity.id, AuthType: "mtls", Extensions: identity}, nil
}

func (p *certificatePolicy) Authorize(_ context.Context, claims *authorization.Claims, target *authorization.CallTarget) (authorization.Result, error) {
	identity := principal{id: "unrecognized-certificate"}
	if claims != nil {
		if mapped, ok := claims.Extensions.(principal); ok {
			identity = mapped
		}
	}
	method, isWorkflowAPI := strings.CutPrefix(target.APIName, workflowService)
	workflowID := workflowIDFromRequest(target.Request)
	allowed := identity.role == "system" ||
		(isWorkflowAPI && p.allow(identity, method, target, workflowID))
	result := authorization.Result{Decision: authorization.DecisionDeny}
	decision := "DENY"
	if allowed {
		result.Decision = authorization.DecisionAllow
		result.Principal = &commonpb.Principal{Type: "mtls", Name: identity.id}
		decision = "ALLOW"
	}
	if p.audit != nil && (!allowed || (identity.role == "client" && method == "StartWorkflowExecution")) {
		p.audit.Info("temporal authorization", "principal", identity.id, "method", method,
			"namespace", target.Namespace, "workflowId", workflowID, "decision", decision)
	}
	return result, nil
}

func (p *certificatePolicy) allow(identity principal, method string, target *authorization.CallTarget, workflowID string) bool {
	if identity.role == "" {
		return false
	}
	if method == "GetSystemInfo" {
		return true
	}
	if target.Namespace != p.namespace {
		return false
	}
	switch identity.role {
	case "worker":
		switch method {
		case "DescribeNamespace", "PollWorkflowTaskQueue", "RespondWorkflowTaskCompleted",
			"RespondWorkflowTaskFailed", "RespondQueryTaskCompleted", "PollActivityTaskQueue",
			"RecordActivityTaskHeartbeat", "RespondActivityTaskCompleted", "RespondActivityTaskFailed",
			"RespondActivityTaskCanceled", "GetWorkflowExecutionHistory":
			return true
		}
	case "reader":
		switch method {
		case "DescribeNamespace", "ListWorkflowExecutions", "DescribeWorkflowExecution", "GetWorkflowExecutionHistory":
			return true
		}
	case "client":
		if workflowID == "" || !strings.HasPrefix(workflowID, identity.client.WorkflowIDPrefix) {
			return false
		}
		switch method {
		case "StartWorkflowExecution":
			request, ok := target.Request.(*workflowservice.StartWorkflowExecutionRequest)
			if !ok {
				return false
			}
			kind := request.GetWorkflowType().GetName()
			queue := request.GetTaskQueue().GetName()
			return queue != "" && slices.Contains(identity.client.WorkflowTypes, kind) && p.queues[kind] == queue
		case "DescribeWorkflowExecution", "GetWorkflowExecutionHistory", "QueryWorkflow":
			return true
		}
	}
	return false
}

func workflowIDFromRequest(request any) string {
	switch req := request.(type) {
	case *workflowservice.StartWorkflowExecutionRequest:
		return req.GetWorkflowId()
	case *workflowservice.GetWorkflowExecutionHistoryRequest:
		return req.GetExecution().GetWorkflowId()
	case *workflowservice.DescribeWorkflowExecutionRequest:
		return req.GetExecution().GetWorkflowId()
	case *workflowservice.QueryWorkflowRequest:
		return req.GetExecution().GetWorkflowId()
	default:
		return ""
	}
}
