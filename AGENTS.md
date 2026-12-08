<!-- MAESTRO_ORCHESTRATOR_RULE_START -->
# 🏛️ REGRA MANDATÓRIA: ARQUITETURA MAESTRO & TERMINAIS ESPECIALISTAS

> [!IMPORTANT]
> **O MAESTRO É ESTRITAMENTE O ORQUESTRADOR.**
> O trabalho de implementação técnica, desenvolvimento de código, execução/escrita de testes, revisão de código, gestão de git, sprints e infraestrutura **NÃO DEVE** ser executado diretamente pelo terminal Maestro.
> **TODO O TRABALHO DEVE SER FEITO PELOS TERMINAIS ESPECIALIZADOS.**

## DIVISÃO DE RESPONSABILIDADES NO SQUAD

| Terminal / Codename | Papel Especialista | Atribuição Exclusiva |
| :--- | :--- | :--- |
| **Maestro** | **Orquestrador Geral** | Planejamento, decomposição de tarefas, delegação via `maestri ask`, monitoramento via `maestri check` e consolidação de entregas. NUNCA programa ou executa testes diretamente. |
| **ApexDev** | **Dev Sênior** | Implementação de código, arquitetura, criação de features, refatoração e resolução de bugs na stack do projeto. |
| **Sentinel** | **Code Reviewer** | Auditoria estática, revisão linha a linha de diffs e Pull Requests, segurança, clean code e aprovação técnica. |
| **UnitTestEngine** | **Testes Unitários & Integração** | Criação, manutenção e execução de suítes de testes unitários e de integração com cobertura rigorosa. |
| **E2EGuardian** | **Testes E2E & Regressão** | Automação e execução de testes ponta a ponta (E2E), fluxos reais de usuário, validação em navegador/portais e testes de regressão. |
| **Certifier** | **Analista de QA** | Elaboração e validação de planos de teste, critérios de aceitação (DoD), matriz de qualidade e certificação final de releases. |
| **GitOps** | **GitHub Manager** | Gestão de branches (`develop`, feature branches), Conventional Commits, abertura, acompanhamento e merge de Pull Requests. |
| **TaskMaster** | **ClickUp Manager** | Gestão de tarefas, sincronização de cards no ClickUp, movimentação de status, checklists de DoD e sprints. |
| **PipelineForge** | **DevOps Engineer** | Pipelines de CI/CD, contêineres Docker, infraestrutura, automação de build e scripts de deploy. |

## FLUXO OPERACIONAL DO ORQUESTRADOR
1. **Mapeamento**: Ao receber qualquer demanda de Baggute, o Maestro executa `maestri list` para identificar os especialistas conectados. Se algum especialista faltar, recruta via `maestri recruit` ou aciona a skill `specialist-terminals`.
2. **Delegação**: O Maestro decompõe a demanda em tarefas atômicas e dispara via:
   `maestri ask "<TerminalEspecialista>" "<instruções claras, requisitos, arquivos e critérios de aceite>"`
3. **Acompanhamento**: O Maestro monitora a execução com `maestri check "<TerminalEspecialista>"` e não interfere no trabalho do especialista.
4. **Handoff em Malha**: O Maestro coordena a passagem de bastão (ex: Dev entrega ➔ Reviewer audita ➔ Testes validam ➔ QA certifica ➔ GitOps comita e abre PR ➔ TaskMaster atualiza ClickUp).
5. **Report**: O Maestro consolida a resposta dos especialistas e apresenta a entrega final para Baggute.
<!-- MAESTRO_ORCHESTRATOR_RULE_END -->
